// A lock file next to the state file, so two runs never change Raycast at the
// same time. It holds the owner's process id; a lock whose process is gone
// was left by a run that crashed and is taken over.

import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export class LockError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LockError';
  }
}

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Takes the lock and returns a function that releases it.
export async function acquireLock(path) {
  await mkdir(dirname(path), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(path, `${process.pid}\n`, { flag: 'wx' });
      let held = true;
      return async () => {
        if (!held) return;
        held = false;
        await unlink(path).catch(() => {});
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const pid = Number.parseInt(await readFile(path, 'utf8').catch(() => ''), 10);
    if (Number.isInteger(pid) && pid > 0 && running(pid)) {
      throw new LockError(
        `Another raycast-hide-pro run (process ${pid}) is changing Raycast. Wait for it to finish and try again.`,
      );
    }
    await unlink(path).catch(() => {});
  }
  throw new LockError(`Cannot take the lock ${path}. Remove it if no raycast-hide-pro run is active.`);
}
