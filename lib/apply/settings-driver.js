// The driver for Raycast 2 on macOS: a thin wrapper around raycast-settings.js,
// which runs under osascript and drives Raycast's launcher and Settings window.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { entryId } from '../state.js';
import { DriverError } from './run.js';

const SCRIPT = fileURLToPath(new URL('./raycast-settings.js', import.meta.url));
const TIMEOUT_MS = 60_000;

// Runs one action of the script and returns its result, or throws a
// DriverError with the script's message.
export function runScript(action, input = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-l', 'JavaScript', SCRIPT, action, JSON.stringify(input)];
    execFile('osascript', args, { timeout: TIMEOUT_MS }, (error, stdout, stderr) => {
      let reply;
      try {
        reply = JSON.parse(stdout);
      } catch {
        const reason = error?.killed ? `timed out after ${TIMEOUT_MS / 1000}s` : (stderr || error?.message || stdout).trim();
        reject(new DriverError(`Raycast Settings: ${action} failed: ${reason}`));
        return;
      }
      if (reply.ok) resolve(reply.result);
      else reject(new DriverError(`Raycast Settings: ${reply.error}`));
    });
  });
}

const target = (cmd) => ({
  extension: cmd.extension,
  extensionTitle: cmd.extensionTitle ?? cmd.extension,
  command: cmd.command,
  title: cmd.title,
  subtitle: cmd.subtitle,
});

export function createSettingsDriver({ run = runScript } = {}) {
  // The latest read, so setEnabled right after isEnabled on the same command
  // does not search for it again. Used once.
  let last = null;
  return {
    name: 'Raycast Settings',
    async check() {
      const { trusted, running } = await run('permission');
      if (!trusted) {
        return {
          ok: false,
          message:
            'this terminal has no Accessibility permission. Allow it in System Settings > ' +
            'Privacy & Security > Accessibility, then run the command again.',
        };
      }
      if (!running) return { ok: false, message: 'Raycast is not running. Open Raycast and try again.' };
      return run('check');
    },
    async isEnabled(cmd) {
      const { enabled } = await run('is-enabled', target(cmd));
      last = { id: entryId(cmd), enabled };
      return enabled;
    },
    async setEnabled(cmd, enabled) {
      const current = last?.id === entryId(cmd) ? last.enabled : undefined;
      last = null;
      await run('set-enabled', { ...target(cmd), enabled, current });
    },
    // Closes the launcher and the Settings window.
    async close() {
      last = null;
      await run('close');
    },
    // Whether this terminal may use Accessibility; opens no window.
    permission() {
      return run('permission');
    },
  };
}
