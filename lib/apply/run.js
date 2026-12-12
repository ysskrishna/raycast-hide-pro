// Runs a plan through a driver and keeps the state file in step. Before a
// command is touched, it is saved as a pending entry, so a crash, a driver
// error or a failed write after the change still leaves a record of it.
//
// A pending entry shows intent, not ownership. If its command is on, the tool
// never changed it and the entry is dropped. If it is off, the tool cannot
// tell whether it or the user turned it off, so the entry is kept as
// unresolved: apply leaves it alone and undo re-enables it only when asked.

import { entryId, readState, statePath, writeState } from '../state.js';

export class DriverError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DriverError';
  }
}

// The state of a command could not be read, even after retries. Nothing was
// changed, so the run can leave that command alone and go on.
export class ReadError extends DriverError {
  constructor(message) {
    super(message);
    this.name = 'ReadError';
  }
}

// Reads whether cmd is enabled, or returns null after a ReadError, which is
// added to skipped.
async function readOrSkip(driver, cmd, skipped) {
  try {
    return await driver.isEnabled(cmd);
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    skipped.push({ ...toEntry(cmd), reason: error.message });
    return null;
  }
}

// The command line that tries the skipped entries again: the same action and
// the options that decide which commands it covers, limited to those entries.
// --yes is left out, so the user is asked again.
export function retryCommand(action, options, entries) {
  const quote = (value) => (/^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`);
  const args = [`raycast-hide-pro ${action}`];
  if (options.bundle) args.push(`--bundle ${quote(options.bundle)}`);
  if (options['extensions-dir']) args.push(`--extensions-dir ${quote(options['extensions-dir'])}`);
  if (options['all-unknown']) args.push('--all-unknown');
  if (options['include-unresolved']) args.push('--include-unresolved');
  for (const entry of entries) args.push(`--include ${quote(`${entry.extension}/${entry.command}`)}`);
  return args.join(' ');
}

const label = (cmd) => `${cmd.extensionTitle ?? cmd.extension} > ${cmd.title}`;
const toEntry = ({ extension, extensionTitle, command, title, subtitle }) => ({
  extension,
  extensionTitle,
  command,
  title,
  ...(subtitle ? { subtitle } : {}),
});

// Disables each planned command that is enabled. Commands that are already
// off were turned off by the user, so they are left out of the state file.
// A command whose state cannot be read is skipped: not touched, not recorded.
export async function applyPlan({
  plan,
  driver,
  raycastVersion,
  path = statePath(),
  now = () => new Date(),
  save = writeState,
}) {
  const state = await readState(path);
  const find = (cmd) => state.disabled.find((entry) => entryId(entry) === entryId(cmd));
  const drop = (entry) => {
    state.disabled = state.disabled.filter((other) => other !== entry);
  };
  const persist = async () => {
    state.raycastVersion = raycastVersion ?? state.raycastVersion;
    state.updatedAt = now().toISOString();
    await save(state, path);
  };
  const result = { disabled: [], alreadyDisabled: [], unresolved: [], skipped: [] };
  for (const cmd of plan.commands) {
    let entry = find(cmd);
    const enabled = await readOrSkip(driver, cmd, result.skipped);
    if (enabled === null) continue;
    if (entry?.pending) {
      if (!enabled) {
        result.unresolved.push(entry);
        continue;
      }
      drop(entry);
      entry = undefined;
    }
    if (!enabled) {
      result.alreadyDisabled.push(cmd);
      continue;
    }
    if (!entry) {
      entry = { ...toEntry(cmd), pending: true };
      state.disabled.push(entry);
      await persist();
    }
    await driver.setEnabled(cmd, false);
    if (await driver.isEnabled(cmd)) {
      if (entry.pending) drop(entry);
      await persist();
      throw new DriverError(`Could not disable ${label(cmd)}`);
    }
    delete entry.pending;
    await persist();
    result.disabled.push(cmd);
  }
  return result;
}

// Re-enables what the state file says this tool disabled, removing each entry
// once it is back on. Unresolved entries are kept and reported unless
// includeUnresolved is set. select(entry) limits undo to some entries. An
// entry whose command cannot be read is skipped and kept.
export async function undoState({
  driver,
  path = statePath(),
  now = () => new Date(),
  save = writeState,
  includeUnresolved = false,
  select = () => true,
}) {
  const state = await readState(path);
  const result = { enabled: [], unresolved: [], skipped: [] };
  for (const entry of state.disabled.filter(select)) {
    const enabled = await readOrSkip(driver, entry, result.skipped);
    if (enabled === null) continue;
    const turnOn = !entry.pending || !enabled;
    if (turnOn && entry.pending && !includeUnresolved) {
      result.unresolved.push(toEntry(entry));
      continue;
    }
    if (turnOn) {
      await driver.setEnabled(entry, true);
      if (!(await driver.isEnabled(entry))) throw new DriverError(`Could not re-enable ${label(entry)}`);
    }
    state.disabled = state.disabled.filter((other) => entryId(other) !== entryId(entry));
    state.updatedAt = now().toISOString();
    await save(state, path);
    if (turnOn) result.enabled.push(toEntry(entry));
  }
  return result;
}
