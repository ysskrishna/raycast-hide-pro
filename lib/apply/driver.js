// A driver turns Raycast commands on and off. Every method is async.
//
//   name                      short label for messages
//   check()                   -> { ok, message }: can the driver run right now?
//   isEnabled(cmd)            -> boolean
//   setEnabled(cmd, enabled)  -> void
//
// cmd is { extension, extensionTitle, command, title }: keys from the scan
// plus the titles shown in Raycast's settings.

import { entryId } from '../state.js';

// Returns the driver for this Mac, or null while none is available.
export function availableDriver() {
  return null;
}

// An in-memory driver for tests. Commands start enabled unless listed.
export function createFakeDriver({ disabled = [] } = {}) {
  const off = new Set(disabled);
  return {
    name: 'fake',
    async check() {
      return { ok: true, message: 'fake driver' };
    },
    async isEnabled(cmd) {
      return !off.has(entryId(cmd));
    },
    async setEnabled(cmd, enabled) {
      if (enabled) off.delete(entryId(cmd));
      else off.add(entryId(cmd));
    },
    disabledIds() {
      return [...off].sort();
    },
  };
}
