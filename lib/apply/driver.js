// A driver turns Raycast commands on and off. Every method is async.
//
//   name                      short label for messages
//   check()                   -> { ok, message }: can the driver run right now?
//   isEnabled(cmd)            -> boolean
//   setEnabled(cmd, enabled)  -> void
//   close()                   optional: tidy up once a run ends, also on error
//
// cmd is { extension, extensionTitle, command, title, subtitle? }: keys from
// the scan plus the titles shown in Raycast's launcher and settings.

import { locate } from '../locate.js';
import { entryId } from '../state.js';
import { createSettingsDriver } from './settings-driver.js';

// Returns { driver } for this Mac, or { driver: null, reason } when none can
// run here. RAYCAST_HIDE_PRO_DRIVER=none turns the driver off.
export async function availableDriver({ platform = process.platform, env = process.env, find = locate } = {}) {
  if (env.RAYCAST_HIDE_PRO_DRIVER === 'none') return { driver: null, reason: 'RAYCAST_HIDE_PRO_DRIVER is none' };
  if (platform !== 'darwin') return { driver: null, reason: 'it needs macOS' };
  try {
    await find();
  } catch (error) {
    return { driver: null, reason: error.message };
  }
  return { driver: createSettingsDriver() };
}

// An in-memory driver for tests. Commands start enabled unless listed. The
// optional hooks run around each call so tests can inspect state mid-run or
// make a call fail: onRead(cmd) before a read, onSet(cmd, enabled) before a
// change and afterSet(cmd, enabled) after it.
export function createFakeDriver({ disabled = [], onRead, onSet, afterSet } = {}) {
  const off = new Set(disabled);
  return {
    name: 'fake',
    async check() {
      return { ok: true, message: 'fake driver' };
    },
    async isEnabled(cmd) {
      await onRead?.(cmd);
      return !off.has(entryId(cmd));
    },
    async setEnabled(cmd, enabled) {
      await onSet?.(cmd, enabled);
      if (enabled) off.delete(entryId(cmd));
      else off.add(entryId(cmd));
      await afterSet?.(cmd, enabled);
    },
    disabledIds() {
      return [...off].sort();
    },
  };
}
