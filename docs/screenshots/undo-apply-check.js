// Exits with status 1 unless raycast-core/askManual is in the state file as a
// command raycast-hide-pro disabled (a finished entry, not pending). That is
// the state undo-apply.tape starts from; without it `undo` prints "Nothing to
// undo" with the state file's path, which includes your home directory.
import { readFileSync } from 'node:fs';
import { statePath } from '../../lib/state.js';

let disabled = [];
try {
  disabled = JSON.parse(readFileSync(statePath(), 'utf8')).disabled ?? [];
} catch {
  // No state file or one that cannot be read: treated as not ready below.
}
const ready = disabled.some(
  (entry) => entry.extension === 'raycast-core' && entry.command === 'askManual' && !entry.pending,
);
if (!ready) {
  console.error(
    'raycast-core/askManual is not disabled by raycast-hide-pro. Run ' +
      '`raycast-hide-pro apply --include raycast-core/askManual` first, then record again.',
  );
  process.exit(1);
}
