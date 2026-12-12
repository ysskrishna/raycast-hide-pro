// The state file: which commands this tool disabled, so undo restores exactly
// those and never re-enables something the user turned off themselves.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const STATE_VERSION = 1;

export function statePath(env = process.env) {
  return env.RAYCAST_HIDE_PRO_STATE || join(homedir(), '.config', 'raycast-hide-pro', 'state.json');
}

export function emptyState() {
  return { version: STATE_VERSION, raycastVersion: null, updatedAt: null, disabled: [] };
}

export function entryId(entry) {
  return `${entry.extension}/${entry.command}`;
}

export async function readState(path = statePath()) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState();
    throw error;
  }
  const state = JSON.parse(text);
  if (state.version !== STATE_VERSION || !Array.isArray(state.disabled)) {
    throw new Error(`Unsupported state file ${path} (version ${state.version}, expected ${STATE_VERSION})`);
  }
  return state;
}

// Writes to a temporary file next to the target, then renames it into place,
// so a crash never leaves a half-written state file.
export async function writeState(state, path = statePath()) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  await rename(temp, path);
}
