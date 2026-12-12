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

export class StateError extends Error {
  constructor(path, problem) {
    super(`Cannot use the state file ${path}: ${problem}. Fix or remove it and try again.`);
    this.name = 'StateError';
  }
}

const isText = (value) => typeof value === 'string' && value.length > 0;
const isTextOrNull = (value) => value === null || typeof value === 'string';

// Returns a description of the first problem in a parsed state file, or null.
function stateProblem(state) {
  if (typeof state !== 'object' || state === null || Array.isArray(state)) return 'it is not a JSON object';
  if (state.version !== STATE_VERSION) return `unsupported version ${state.version}, expected ${STATE_VERSION}`;
  if (!isTextOrNull(state.raycastVersion)) return 'raycastVersion must be a string or null';
  if (!isTextOrNull(state.updatedAt)) return 'updatedAt must be a string or null';
  if (!Array.isArray(state.disabled)) return 'disabled must be a list';
  const seen = new Set();
  for (const [index, entry] of state.disabled.entries()) {
    const where = `disabled[${index}]`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return `${where} is not an object`;
    for (const field of ['extension', 'command', 'title']) {
      if (!isText(entry[field])) return `${where}.${field} must be a non-empty string`;
    }
    for (const field of ['extensionTitle', 'subtitle']) {
      if (entry[field] !== undefined && typeof entry[field] !== 'string') return `${where}.${field} must be a string`;
    }
    if (entry.pending !== undefined && entry.pending !== true) return `${where}.pending must be true when present`;
    if (seen.has(entryId(entry))) return `${where} repeats ${entryId(entry)}`;
    seen.add(entryId(entry));
  }
  return null;
}

// Reads and validates the whole file before anything acts on it.
export async function readState(path = statePath()) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState();
    throw error;
  }
  let state;
  try {
    state = JSON.parse(text);
  } catch {
    throw new StateError(path, 'it is not valid JSON');
  }
  const problem = stateProblem(state);
  if (problem) throw new StateError(path, problem);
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
