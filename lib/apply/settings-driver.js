// The driver for Raycast 2 on macOS: a thin wrapper around raycast-settings.js,
// which runs under osascript and drives Raycast's launcher and Settings window.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { entryId } from '../state.js';
import { DriverError, ReadError } from './run.js';

const SCRIPT = fileURLToPath(new URL('./raycast-settings.js', import.meta.url));
const TIMEOUT_MS = 60_000;

const STOPPED = 'Raycast Settings: the run was stopped';

// A read only searches and never clicks, so a failed one (another app came
// to the front, the launcher closed, the results did not settle) is tried
// again this many times, after a short pause.
const READ_RETRIES = 2;
const RETRY_PAUSE_MS = 1000;

// Runs one action of the script and returns its result, or throws a
// DriverError with the script's message. Aborting the signal kills the script.
export function runScript(action, input = {}, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-l', 'JavaScript', SCRIPT, action, JSON.stringify(input)];
    execFile('osascript', args, { timeout: TIMEOUT_MS, signal }, (error, stdout, stderr) => {
      if (signal?.aborted) {
        reject(new DriverError(STOPPED));
        return;
      }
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

export function createSettingsDriver({ run = runScript, retryPauseMs = RETRY_PAUSE_MS } = {}) {
  // The latest read, so setEnabled right after isEnabled on the same command
  // does not search for it again. Used once.
  let last = null;
  // After cancel, no further action starts; the one running is killed.
  let cancelled = false;
  const controller = new AbortController();
  let active = Promise.resolve();
  const call = (action, input) => {
    if (cancelled) return Promise.reject(new DriverError(STOPPED));
    const result = run(action, input, { signal: controller.signal });
    active = result.catch(() => {});
    return result;
  };
  return {
    name: 'Raycast Settings',
    async check() {
      const { trusted, running } = await call('permission');
      if (!trusted) {
        return {
          ok: false,
          message:
            'this terminal has no Accessibility permission. Allow it in System Settings > ' +
            'Privacy & Security > Accessibility, then run the command again.',
        };
      }
      if (!running) return { ok: false, message: 'Raycast is not running. Open Raycast and try again.' };
      return call('check');
    },
    async isEnabled(cmd) {
      last = null;
      for (let attempt = 0; ; attempt++) {
        try {
          const { enabled } = await call('is-enabled', { ...target(cmd), ...(attempt > 0 && { retry: true }) });
          last = { id: entryId(cmd), enabled };
          return enabled;
        } catch (error) {
          if (cancelled) throw error;
          if (attempt === READ_RETRIES) throw new ReadError(error.message);
          await new Promise((resolve) => setTimeout(resolve, retryPauseMs));
        }
      }
    },
    async setEnabled(cmd, enabled) {
      const current = last?.id === entryId(cmd) ? last.enabled : undefined;
      last = null;
      await call('set-enabled', { ...target(cmd), enabled, current });
    },
    // Stops the run: kills the running action and waits for it to end.
    async cancel() {
      cancelled = true;
      controller.abort();
      await active;
    },
    // Closes the launcher and the Settings window, also after cancel.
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
