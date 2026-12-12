// Exits with status 1 unless raycast-core/askManual is in the state file as a
// command raycast-hide-pro disabled (a finished entry, not pending). That is
// the state undo-apply.tape starts from; without it `undo` prints "Nothing to
// undo" with the state file's path, which includes your home directory.
// The file is read with the CLI's own validation, and every failure prints the
// same fixed message, so nothing here can print a path either.
import { readState } from '../../lib/state.js';

let ready = false;
try {
  const { disabled } = await readState();
  ready = disabled.some(
    (entry) => entry.extension === 'raycast-core' && entry.command === 'askManual' && !entry.pending,
  );
} catch {
  // Unreadable or invalid state file: not ready.
}
if (!ready) {
  console.error(
    'The state file does not list raycast-core/askManual as disabled by raycast-hide-pro, ' +
      'or raycast-hide-pro cannot use it. Fix that with `raycast-hide-pro doctor` and ' +
      '`raycast-hide-pro apply --include raycast-core/askManual`, then record again.',
  );
  process.exit(1);
}
