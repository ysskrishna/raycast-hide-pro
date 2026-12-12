// Runs a plan through a driver and keeps the state file in step, writing it
// after every change so an interrupted run can still be undone.

import { entryId, readState, statePath, writeState } from '../state.js';

export class DriverError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DriverError';
  }
}

const label = (cmd) => `${cmd.extensionTitle ?? cmd.extension} > ${cmd.title}`;
const toEntry = ({ extension, extensionTitle, command, title }) => ({ extension, extensionTitle, command, title });

// Disables each planned command that is enabled. Commands that are already
// off were turned off by the user, so they are left out of the state file.
export async function applyPlan({ plan, driver, raycastVersion, path = statePath(), now = () => new Date() }) {
  const state = await readState(path);
  const recorded = new Set(state.disabled.map(entryId));
  const result = { disabled: [], alreadyDisabled: [] };
  for (const cmd of plan.commands) {
    if (!(await driver.isEnabled(cmd))) {
      result.alreadyDisabled.push(cmd);
      continue;
    }
    await driver.setEnabled(cmd, false);
    if (await driver.isEnabled(cmd)) throw new DriverError(`Could not disable ${label(cmd)}`);
    if (!recorded.has(entryId(cmd))) {
      state.disabled.push(toEntry(cmd));
      recorded.add(entryId(cmd));
    }
    state.raycastVersion = raycastVersion ?? state.raycastVersion;
    state.updatedAt = now().toISOString();
    await writeState(state, path);
    result.disabled.push(cmd);
  }
  return result;
}

// Re-enables only what the state file says this tool disabled, removing each
// entry once it is back on.
export async function undoState({ driver, path = statePath(), now = () => new Date() }) {
  const state = await readState(path);
  const enabled = [];
  for (const entry of [...state.disabled]) {
    await driver.setEnabled(entry, true);
    if (!(await driver.isEnabled(entry))) throw new DriverError(`Could not re-enable ${label(entry)}`);
    state.disabled = state.disabled.filter((other) => entryId(other) !== entryId(entry));
    state.updatedAt = now().toISOString();
    await writeState(state, path);
    enabled.push(entry);
  }
  return { enabled };
}
