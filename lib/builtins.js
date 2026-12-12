// Extracts Raycast's built-in extensions and commands from its bundled
// backend. Extensions are found by object shape (`key`, `title`, `commands`),
// never by minified identifier names, so the parser survives rebuilds.

import { readFile } from 'node:fs/promises';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

export const PLATFORM = 'macos';
const PLATFORM_KEYS = new Set(['macos', 'windows', 'linux']);
const DEFAULT_COMMAND_TYPE = 'no-view-command';

// Marks a value the parser cannot work out statically.
export const UNRESOLVED = Symbol('unresolved');

function keyName(prop) {
  if (prop.type !== 'Property' || prop.computed) return undefined;
  return prop.key.type === 'Identifier' ? prop.key.name : String(prop.key.value);
}

function propsOf(object) {
  const out = new Map();
  for (const prop of object.properties) {
    const name = keyName(prop);
    if (name !== undefined) out.set(name, prop.value);
  }
  return out;
}

// Collects identifiers bound exactly once (`const x = ...` or `x = ...`), so
// shared constants such as platform availability maps can be followed.
// Names bound more than once are ambiguous and left unresolved.
function collectBindings(ast) {
  const bindings = new Map();
  const add = (name, node) => bindings.set(name, bindings.has(name) ? null : node);
  walk.full(ast, (node) => {
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init) {
      add(node.id.name, node.init);
    } else if (
      node.type === 'AssignmentExpression' &&
      node.operator === '=' &&
      node.left.type === 'Identifier'
    ) {
      add(node.left.name, node.right);
    }
  });
  return bindings;
}

function isPlatformMap(value) {
  if (!value || typeof value !== 'object') return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => PLATFORM_KEYS.has(key));
}

// Picks this platform's value from a `{ macos, windows }` map.
function forPlatform(value) {
  return isPlatformMap(value) ? value[PLATFORM] : value;
}

function evaluate(node, bindings, depth = 0) {
  if (!node || depth > 8) return UNRESOLVED;
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'TemplateLiteral':
      return node.expressions.length === 0 ? node.quasis[0].value.cooked : UNRESOLVED;
    case 'UnaryExpression': {
      if (node.operator === 'void') return undefined;
      if (node.operator !== '!') return UNRESOLVED;
      const value = evaluate(node.argument, bindings, depth + 1);
      return value === UNRESOLVED ? UNRESOLVED : !value;
    }
    case 'Identifier': {
      if (node.name === 'undefined') return undefined;
      const bound = bindings.get(node.name);
      return bound ? evaluate(bound, bindings, depth + 1) : UNRESOLVED;
    }
    case 'ObjectExpression': {
      const out = {};
      for (const prop of node.properties) {
        const name = keyName(prop);
        if (name === undefined) return UNRESOLVED;
        out[name] = evaluate(prop.value, bindings, depth + 1);
      }
      return out;
    }
    case 'CallExpression': {
      // A helper that picks a value per platform: f({ macos: ..., windows: ... }).
      const [arg] = node.arguments;
      if (node.arguments.length === 1 && arg.type === 'ObjectExpression') {
        const value = evaluate(arg, bindings, depth + 1);
        if (isPlatformMap(value)) return value;
      }
      return UNRESOLVED;
    }
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      return UNRESOLVED;
    default:
      return UNRESOLVED;
  }
}

function availabilityStatus(value) {
  // Raycast treats a missing availability as production.
  if (value === undefined) return { available: true };
  if (value === UNRESOLVED) return { available: true, unresolved: true };
  const status = forPlatform(value);
  if (status === undefined && isPlatformMap(value)) {
    return { available: false, reason: `not-on-${PLATFORM}` };
  }
  if (status === UNRESOLVED) return { available: true, unresolved: true };
  if (status === 'production') return { available: true };
  return { available: false, reason: `availability:${status}` };
}

function textOf(node, bindings, fallback) {
  if (!node) return fallback;
  // Titles built at runtime, such as (e) => `Translate to ${...}`, keep their
  // fixed text with "..." for each placeholder.
  if (node.type === 'ArrowFunctionExpression' && node.body.type === 'TemplateLiteral') {
    return node.body.quasis.map((quasi) => quasi.value.cooked).join('...');
  }
  const value = forPlatform(evaluate(node, bindings));
  return typeof value === 'string' ? value : fallback;
}

// Commands look like `f({ title, ... }).actions([...])` or `f({ title, ... })`.
// Small helpers such as `f('Title', '/path', { availability })` are also used.
function commandShape(node) {
  let current = node;
  while (current && current.type === 'CallExpression') {
    const [first] = current.arguments;
    if (first?.type === 'ObjectExpression' && propsOf(first).has('title')) {
      return { props: propsOf(first) };
    }
    current = current.callee.type === 'MemberExpression' ? current.callee.object : null;
  }
  if (node?.type === 'CallExpression') {
    const [first, ...rest] = node.arguments;
    if (first && (first.type === 'Literal' || first.type === 'TemplateLiteral')) {
      const options = rest.find((arg) => arg.type === 'ObjectExpression');
      const props = options ? propsOf(options) : new Map();
      props.set('title', first);
      return { props };
    }
  }
  return null;
}

function parseCommand(key, valueNode, extension, bindings) {
  const shape = commandShape(valueNode);
  if (!shape) {
    return {
      key,
      title: key,
      type: DEFAULT_COMMAND_TYPE,
      visible: extension.visible,
      ...(extension.visible ? { unresolved: ['shape'] } : { hiddenReason: extension.hiddenReason }),
    };
  }

  const { props } = shape;
  const unresolved = [];
  const command = {
    key,
    title: textOf(props.get('title'), bindings, key),
    type: textOf(props.get('type'), bindings, DEFAULT_COMMAND_TYPE),
  };
  const subtitle = textOf(props.get('subtitle'), bindings, undefined);
  if (subtitle) command.subtitle = subtitle;

  if (props.has('proFeature')) {
    // A resolved falsy value (void 0, null, false) means the command is free.
    // An expression that cannot be resolved counts as Pro and is flagged.
    const proFeature = evaluate(props.get('proFeature'), bindings);
    if (proFeature === UNRESOLVED) {
      command.proFeature = true;
      unresolved.push('proFeature');
    } else if (proFeature) {
      command.proFeature = typeof proFeature === 'string' ? proFeature : true;
    }
  }

  let hiddenReason = extension.hiddenReason;
  if (!hiddenReason && props.has('availability')) {
    const status = availabilityStatus(evaluate(props.get('availability'), bindings));
    if (status.unresolved) unresolved.push('availability');
    if (!status.available) hiddenReason = status.reason;
  }
  if (!hiddenReason && props.has('visibility')) {
    if (evaluate(props.get('visibility'), bindings) === false) hiddenReason = 'visibility:false';
  }

  command.visible = !hiddenReason;
  if (hiddenReason) command.hiddenReason = hiddenReason;
  if (unresolved.length > 0 && command.visible) command.unresolved = unresolved;
  return command;
}

function parseExtension(props, bindings) {
  const key = evaluate(props.get('key'), bindings);
  if (typeof key !== 'string') return null;

  const extension = { key, title: textOf(props.get('title'), bindings, key), source: 'builtin' };
  const unresolved = [];
  let hiddenReason;
  if (evaluate(props.get('isHiddenFromSettings'), bindings) === true) {
    hiddenReason = 'hidden-from-settings';
  } else if (props.has('availability')) {
    const status = availabilityStatus(evaluate(props.get('availability'), bindings));
    if (status.unresolved) unresolved.push('availability');
    if (!status.available) hiddenReason = status.reason;
  }
  extension.visible = !hiddenReason;
  if (hiddenReason) extension.hiddenReason = hiddenReason;
  if (unresolved.length > 0 && extension.visible) extension.unresolved = unresolved;

  // dynamicCommands are generated at runtime (per app, per chat) and are skipped.
  extension.commands = props
    .get('commands')
    .properties.filter((prop) => keyName(prop) !== undefined)
    .map((prop) => parseCommand(keyName(prop), prop.value, extension, bindings));
  return extension;
}

export function parseBuiltins(source) {
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const bindings = collectBindings(ast);
  const extensions = [];
  const seen = new Set();
  walk.full(ast, (node) => {
    if (node.type !== 'CallExpression') return;
    const [first] = node.arguments;
    if (first?.type !== 'ObjectExpression') return;
    const props = propsOf(first);
    if (!props.has('key') || !props.has('title') || props.get('commands')?.type !== 'ObjectExpression') {
      return;
    }
    const extension = parseExtension(props, bindings);
    if (extension && !seen.has(extension.key)) {
      seen.add(extension.key);
      extensions.push(extension);
    }
  });
  return extensions;
}

export async function loadBuiltins(bundlePath) {
  return parseBuiltins(await readFile(bundlePath, 'utf8'));
}
