#!/usr/bin/env node
// raycast-hide-pro: list Raycast commands that need Raycast Pro.

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadBuiltins } from '../lib/builtins.js';
import { locate, UnsupportedError } from '../lib/locate.js';
import { proReason } from '../lib/pro-rule.js';
import { defaultExtensionsDir, loadStoreExtensions } from '../lib/store.js';

const { version: VERSION } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

const USAGE = `raycast-hide-pro ${VERSION}
Lists Raycast commands that need Raycast Pro. Independent tool, not affiliated with Raycast.

Usage:
  raycast-hide-pro scan [--json] [--pro-only]
  raycast-hide-pro doctor

Options:
  --json                 Print the scan as JSON
  --pro-only             Only list commands that need Raycast Pro
  --bundle <path>        Read this backend bundle instead of locating Raycast.app
  --extensions-dir <dir> Read store extensions from this folder
                         (default: ~/.config/raycast/extensions)
  -h, --help             Show this help
  -v, --version          Show the version`;

const OPTIONS = {
  json: { type: 'boolean', default: false },
  'pro-only': { type: 'boolean', default: false },
  bundle: { type: 'string' },
  'extensions-dir': { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
};

async function resolveRaycast(values) {
  if (values.bundle) return { bundlePath: values.bundle };
  return locate();
}

// Parses the bundle and fails when it holds no built-in extensions, which
// means Raycast changed how the bundle is laid out. Shared by scan and doctor.
async function loadValidBuiltins(bundlePath) {
  let builtins;
  try {
    builtins = await loadBuiltins(bundlePath);
  } catch (error) {
    throw new UnsupportedError(
      `Unsupported Raycast bundle layout: could not parse ${bundlePath}: ${error.message}`,
    );
  }
  const commands = builtins.flatMap((ext) => ext.commands);
  if (builtins.length === 0 || commands.length === 0) {
    throw new UnsupportedError(
      `Unsupported Raycast bundle layout: found no built-in extensions or commands in ${bundlePath}`,
    );
  }
  return { builtins, commands };
}

function toReportCommand(command, extension) {
  const reason = proReason(command, extension);
  const out = { key: command.key, title: command.title };
  if (command.subtitle) out.subtitle = command.subtitle;
  out.type = command.type;
  out.pro = reason !== null;
  if (reason) out.proReason = reason;
  if (command.unresolved) out.unresolved = command.unresolved;
  if (command.unverified) out.unverified = true;
  return out;
}

async function buildReport(values) {
  const raycast = await resolveRaycast(values);
  const { builtins } = await loadValidBuiltins(raycast.bundlePath);
  const store = await loadStoreExtensions(values['extensions-dir'] ?? defaultExtensionsDir());
  const byTitle = (a, b) => a.title.localeCompare(b.title);

  const extensions = [];
  let hiddenCommands = 0;
  for (const extension of [...builtins.sort(byTitle), ...store]) {
    hiddenCommands += extension.commands.filter((cmd) => !cmd.visible).length;
    if (!extension.visible) continue;
    const commands = extension.commands
      .filter((cmd) => cmd.visible)
      .map((cmd) => toReportCommand(cmd, extension));
    if (commands.length === 0) continue;
    extensions.push({ key: extension.key, title: extension.title, source: extension.source, commands });
  }

  const commands = extensions.flatMap((ext) => ext.commands);
  return {
    raycast,
    summary: {
      builtinExtensions: builtins.length,
      storeExtensions: store.length,
      extensions: extensions.length,
      commands: commands.length,
      proCommands: commands.filter((cmd) => cmd.pro).length,
      hiddenCommands,
    },
    extensions,
  };
}

function filterProOnly(report) {
  const extensions = report.extensions
    .map((ext) => ({ ...ext, commands: ext.commands.filter((cmd) => cmd.pro) }))
    .filter((ext) => ext.commands.length > 0);
  return { ...report, extensions };
}

function formatTable(report) {
  const { raycast, summary } = report;
  const lines = [];
  lines.push(raycast.version ? `Raycast ${raycast.version} (${raycast.appPath})` : `Bundle ${raycast.bundlePath}`);
  lines.push(
    `${summary.extensions} extensions, ${summary.commands} commands, ${summary.proCommands} need Raycast Pro` +
      ` (${summary.hiddenCommands} hidden or unavailable commands skipped)`,
  );
  const titleWidth = Math.max(
    20,
    ...report.extensions.flatMap((ext) => ext.commands.map((cmd) => cmd.title.length)),
  );
  let flagged = false;
  for (const ext of report.extensions) {
    lines.push('', `${ext.title} (${ext.key}${ext.source === 'store' ? ', store' : ''})`);
    for (const cmd of ext.commands) {
      const mark = cmd.pro ? 'PRO' : '   ';
      const note = cmd.unresolved || cmd.unverified ? '?' : '';
      if (note) flagged = true;
      const detail = [cmd.proReason, note].filter(Boolean).join(' ');
      lines.push(`  ${mark}  ${cmd.title.padEnd(titleWidth)}  ${detail}`.trimEnd());
    }
  }
  if (flagged) {
    lines.push('', '? = inferred, not confirmed from Raycast itself (see --json for details)');
  }
  return lines.join('\n');
}

async function scan(values) {
  let report = await buildReport(values);
  if (values['pro-only']) report = filterProOnly(report);
  console.log(values.json ? JSON.stringify(report, null, 2) : formatTable(report));
  return 0;
}

async function doctor(values) {
  let failed = false;
  const check = (ok, message) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${message}`);
    if (!ok) failed = true;
  };

  const nodeMajor = Number(process.versions.node.split('.')[0]);
  check(nodeMajor >= 20, `Node.js ${process.versions.node} (needs 20 or newer)`);
  check(process.platform === 'darwin', `Platform ${process.platform} (needs macOS)`);

  let raycast;
  try {
    raycast = await resolveRaycast(values);
    check(true, raycast.version ? `Raycast ${raycast.version} at ${raycast.appPath}` : `Bundle ${raycast.bundlePath}`);
  } catch (error) {
    check(false, error.message);
  }

  if (raycast) {
    try {
      const { builtins, commands } = await loadValidBuiltins(raycast.bundlePath);
      check(true, `Parsed ${builtins.length} built-in extensions and ${commands.length} commands from the bundle`);
    } catch (error) {
      check(false, error.message);
    }
  }

  const dir = values['extensions-dir'] ?? defaultExtensionsDir();
  try {
    const store = await loadStoreExtensions(dir);
    check(true, `${store.length} store extensions in ${dir}`);
  } catch (error) {
    check(false, `Could not read ${dir}: ${error.message}`);
  }
  return failed ? 1 : 0;
}

async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    console.log(VERSION);
    return 0;
  }
  const [command] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return values.help ? 0 : 2;
  }
  try {
    if (command === 'scan') return await scan(values);
    if (command === 'doctor') return await doctor(values);
  } catch (error) {
    if (error instanceof UnsupportedError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
  console.error(`Unknown command: ${command}\n\n${USAGE}`);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
