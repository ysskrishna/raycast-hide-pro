#!/usr/bin/env node
// raycast-hide-pro: list Raycast commands that need Raycast Pro, and plan hiding them.

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { availableDriver } from '../lib/apply/driver.js';
import { buildPlan, checkSelectorSyntax, PlanError, selects } from '../lib/apply/plan.js';
import { applyPlan, DriverError, retryCommand, undoState } from '../lib/apply/run.js';
import { loadBuiltins } from '../lib/builtins.js';
import { locate, UnsupportedError } from '../lib/locate.js';
import { acquireLock, LockError } from '../lib/lock.js';
import { proReason } from '../lib/pro-rule.js';
import { readState, StateError, statePath } from '../lib/state.js';
import { defaultExtensionsDir, loadStoreExtensions } from '../lib/store.js';

const { version: VERSION } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

const USAGE = `raycast-hide-pro ${VERSION}
Lists Raycast commands that need Raycast Pro. Independent tool, not affiliated with Raycast.

Usage:
  raycast-hide-pro scan [--json] [--pro-only]
  raycast-hide-pro apply [--dry-run] [--yes] [--include <sel>]... [--exclude <sel>]... [--all-unknown] [--json]
  raycast-hide-pro undo [--yes] [--include <sel>]... [--exclude <sel>]... [--include-unresolved]
  raycast-hide-pro doctor

Options:
  --json                 Print JSON (scan and apply --dry-run)
  --pro-only             Only list commands that need Raycast Pro
  --dry-run              Show what apply would disable and change nothing
  -y, --yes              Change Raycast without asking for confirmation
  --include <sel>        Only act on commands matching sel (repeatable)
  --exclude <sel>        Leave out commands matching sel (repeatable)
                         sel is an extension key (ai) or extension/command (ai/openAiChat)
  --all-unknown          Also plan Pro commands marked ? (inferred, not confirmed)
  --include-unresolved   Also re-enable commands an interrupted apply may have turned off
  --bundle <path>        Read this backend bundle instead of locating Raycast.app
  --extensions-dir <dir> Read store extensions from this folder
                         (default: ~/.config/raycast/extensions)
  -h, --help             Show this help
  -v, --version          Show the version`;

const OPTIONS = {
  json: { type: 'boolean', default: false },
  'pro-only': { type: 'boolean', default: false },
  'dry-run': { type: 'boolean', default: false },
  yes: { type: 'boolean', short: 'y', default: false },
  include: { type: 'string', multiple: true, default: [] },
  exclude: { type: 'string', multiple: true, default: [] },
  'all-unknown': { type: 'boolean', default: false },
  'include-unresolved': { type: 'boolean', default: false },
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

function raycastLine(raycast) {
  return raycast.version ? `Raycast ${raycast.version} (${raycast.appPath})` : `Bundle ${raycast.bundlePath}`;
}

function formatTable(report) {
  const { raycast, summary } = report;
  const lines = [];
  lines.push(raycastLine(raycast));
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

function commands(count) {
  return `${count} ${count === 1 ? 'command' : 'commands'}`;
}

function formatPlan(raycast, plan) {
  const count = plan.commands.length;
  const lines = [raycastLine(raycast), `Would disable ${commands(count)} that ${count === 1 ? 'needs' : 'need'} Raycast Pro:`];
  const titleWidth = Math.max(20, ...plan.commands.map((cmd) => cmd.title.length));
  let group;
  for (const cmd of plan.commands) {
    if (cmd.extension !== group) {
      group = cmd.extension;
      lines.push('', `${cmd.extensionTitle} (${cmd.extension})`);
    }
    const detail = [cmd.proReason, cmd.unknown ? '?' : ''].filter(Boolean).join(' ');
    lines.push(`  ${cmd.title.padEnd(titleWidth)}  ${detail}`.trimEnd());
  }
  if (plan.skippedUnknown.length > 0) {
    lines.push(
      '',
      `Skipped ${plan.skippedUnknown.length} Pro ${plan.skippedUnknown.length === 1 ? 'command' : 'commands'} marked ? (inferred, not confirmed); add --all-unknown to include them.`,
    );
  }
  return lines.join('\n');
}

async function requireDriver() {
  const { driver, reason } = await availableDriver();
  if (!driver) {
    console.error(
      `Cannot change Raycast settings here: ${reason}.\n` +
        'Run `raycast-hide-pro apply --dry-run` to preview what apply would disable.',
    );
  }
  return driver;
}

// Asks before changing Raycast. --yes answers for the user; without a
// terminal to ask in, nothing is changed.
async function confirm(values, question) {
  if (values.yes) return true;
  if (!process.stdin.isTTY) {
    console.error('\nNot running in a terminal, so cannot ask for confirmation. Pass --yes to go ahead.');
    return false;
  }
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await prompt.question(`\n${question} [y/N] `)).trim());
  } finally {
    prompt.close();
  }
}

// Runs one change to Raycast while holding the lock. Raycast's windows are
// closed at the end, also after an error, Ctrl-C or SIGTERM. On a signal the
// running driver action is stopped first, so no change starts after it.
async function withDriver(driver, change) {
  const release = await acquireLock(`${statePath()}.lock`);
  let finishing = null;
  const finish = () =>
    (finishing ??= (async () => {
      await driver.close?.().catch(() => {});
      await release();
    })());
  const interrupt = (signal) => {
    console.error('\nStopped. Closing Raycast windows.');
    Promise.resolve(driver.cancel?.())
      .catch(() => {})
      .then(finish)
      .finally(() => process.exit(signal === 'SIGTERM' ? 143 : 130));
  };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    console.log(
      '\nChanging Raycast settings. Keep your hands off the mouse and keyboard until this finishes:' +
        ' Raycast windows open, and clicks and key presses are sent to them.',
    );
    const status = await driver.check();
    if (!status.ok) {
      console.error(`Cannot change Raycast settings (${driver.name}): ${status.message}`);
      return 1;
    }
    return await change();
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    await finish();
  }
}

const label = (entry) => `${entry.extensionTitle ?? entry.extension} > ${entry.title}`;

async function apply(values) {
  const dryRun = values['dry-run'];
  const driver = dryRun ? null : await requireDriver();
  if (!dryRun && !driver) return 1;

  const report = await buildReport(values);
  const plan = buildPlan(report, {
    include: values.include,
    exclude: values.exclude,
    allUnknown: values['all-unknown'],
  });
  if (values.json) console.log(JSON.stringify({ raycast: report.raycast, plan }, null, 2));
  else console.log(formatPlan(report.raycast, plan));
  if (dryRun) {
    if (!values.json) console.log('\nDry run: nothing was changed.');
    return 0;
  }

  if (plan.commands.length === 0) {
    console.log('\nNothing to disable.');
    return 0;
  }
  if (!(await confirm(values, `Disable ${commands(plan.commands.length)} in Raycast?`))) return nothingChanged();
  return withDriver(driver, () =>
    reportRun(applyPlan({ plan, driver, raycastVersion: report.raycast.version }), (result, stopped) => {
      const off = result.alreadyDisabled.length;
      console.log(
        `\nDisabled ${commands(result.disabled.length)}${stopped ? ' before the run stopped' : ''}.` +
          (off > 0 ? ` ${commands(off)} ${off === 1 ? 'was' : 'were'} already off and stay as they are.` : '') +
          `\nRun \`raycast-hide-pro undo\` to turn them back on.`,
      );
      reportUnresolved(result.unresolved);
      return reportSkipped(result.skipped, stopped ? null : retryCommand('apply', values, result.skipped));
    }),
  );
}

// Waits for a run and reports its result with report(result, stopped). A run
// that stopped part way, with the result so far on its error, is reported too
// before the error is passed on.
async function reportRun(running, report) {
  let result;
  try {
    result = await running;
  } catch (error) {
    if (error.result) report(error.result, true);
    throw error;
  }
  return report(result, false);
}

// Declining in a terminal is a normal end; a run that could not ask failed.
function nothingChanged() {
  console.log('Nothing was changed.');
  return process.stdin.isTTY ? 0 : 1;
}

// Commands an interrupted apply recorded as pending that are now off: the tool
// cannot tell whether it or the user turned them off, so it leaves them alone.
function reportUnresolved(entries) {
  if (entries.length === 0) return;
  console.error(
    `\nLeft ${commands(entries.length)} as ${entries.length === 1 ? 'it is' : 'they are'}: an interrupted apply` +
      ' may have turned them off, or you did:\n' +
      entries.map((entry) => `  ${label(entry)}`).join('\n') +
      '\nRun `raycast-hide-pro undo --include-unresolved` to turn them back on.',
  );
}

// Commands whose state could not be read are left as they are. retry is the
// command line that tries them again, if any. Returns the exit code: 1 when
// any were skipped.
function reportSkipped(entries, retry) {
  if (entries.length === 0) return 0;
  console.error(
    `\nSkipped ${commands(entries.length)}: could not read ${entries.length === 1 ? 'its' : 'their'} state, so ` +
      `${entries.length === 1 ? 'it was' : 'they were'} left as ${entries.length === 1 ? 'it is' : 'they are'}:\n` +
      entries.map((entry) => `  ${label(entry)}: ${entry.reason}`).join('\n') +
      (retry ? `\nRun this to try again: ${retry}` : ''),
  );
  return 1;
}

// --include and --exclude pick state entries for undo.
function undoSelection(values) {
  checkSelectorSyntax(values.include, '--include');
  checkSelectorSyntax(values.exclude, '--exclude');
  const picks = (selectors, entry) => selectors.some((s) => selects(s, entry.extension, entry.command));
  return (entry) =>
    (values.include.length === 0 || picks(values.include, entry)) && !picks(values.exclude, entry);
}

async function undo(values) {
  const select = undoSelection(values);
  const driver = await requireDriver();
  if (!driver) return 1;
  const entries = (await readState()).disabled.filter(select);
  if (entries.length === 0) {
    const what = values.include.length + values.exclude.length > 0 ? 'matching commands' : 'commands';
    console.log(`Nothing to undo: ${statePath()} lists no ${what} disabled by raycast-hide-pro.`);
    return 0;
  }
  console.log(
    `Would re-enable ${commands(entries.length)} that raycast-hide-pro disabled:\n` +
      entries
        .map((entry) => `  ${label(entry)}${entry.pending ? '  (from an interrupted apply, checked first)' : ''}`)
        .join('\n'),
  );
  if (!(await confirm(values, `Re-enable ${commands(entries.length)} in Raycast?`))) return nothingChanged();
  const includeUnresolved = values['include-unresolved'];
  return withDriver(driver, () =>
    reportRun(undoState({ driver, select, includeUnresolved }), ({ enabled, unresolved, skipped }, stopped) => {
      console.log(
        `\nRe-enabled ${commands(enabled.length)} that raycast-hide-pro had disabled` +
          `${stopped ? ' before the run stopped' : ''}.`,
      );
      reportUnresolved(unresolved);
      return reportSkipped(skipped, stopped ? null : retryCommand('undo', values, skipped));
    }),
  );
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

  try {
    const { disabled } = await readState();
    const pending = disabled.filter((entry) => entry.pending).length;
    check(
      true,
      `State file ${statePath()}: ${commands(disabled.length)} disabled by raycast-hide-pro` +
        (pending > 0 ? `, ${pending} from an interrupted apply` : ''),
    );
  } catch (error) {
    check(false, error.message);
  }

  const { driver } = await availableDriver();
  if (driver?.permission) {
    try {
      const { trusted } = await driver.permission();
      check(
        trusted,
        trusted
          ? 'This terminal has Accessibility permission (needed by apply and undo)'
          : 'This terminal has no Accessibility permission, which apply and undo need.' +
              ' Allow it in System Settings > Privacy & Security > Accessibility.',
      );
    } catch (error) {
      check(false, error.message);
    }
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
    if (command === 'apply') return await apply(values);
    if (command === 'undo') return await undo(values);
    if (command === 'doctor') return await doctor(values);
  } catch (error) {
    if (error instanceof PlanError) {
      console.error(error.message);
      return 2;
    }
    if (
      error instanceof UnsupportedError ||
      error instanceof DriverError ||
      error instanceof StateError ||
      error instanceof LockError
    ) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
  console.error(`Unknown command: ${command}\n\n${USAGE}`);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
