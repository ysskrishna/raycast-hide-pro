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
  const result = { disabled: [], alreadyDisabled: [], unresolved: [] };
  for (const cmd of plan.commands) {
    let entry = find(cmd);
    const enabled = await driver.isEnabled(cmd);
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
// includeUnresolved is set. select(entry) limits undo to some entries.
export async function undoState({
  driver,
  path = statePath(),
  now = () => new Date(),
  save = writeState,
  includeUnresolved = false,
  select = () => true,
}) {
  const state = await readState(path);
  const result = { enabled: [], unresolved: [] };
  for (const entry of state.disabled.filter(select)) {
    const turnOn = !entry.pending || !(await driver.isEnabled(entry));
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
