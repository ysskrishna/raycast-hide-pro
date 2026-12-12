import assert from 'node:assert/strict';
import { access, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { acquireLock, LockError } from '../lib/lock.js';

test('the lock keeps a second run out and is taken over from a crashed run', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'raycast-hide-pro-')), 'nested', 'state.json.lock');
  const release = await acquireLock(path);
  await assert.rejects(acquireLock(path), LockError);
  await release();
  await assert.rejects(access(path), { code: 'ENOENT' });

  // No process has this id, so the lock is stale.
  await writeFile(path, '99999999\n');
  const again = await acquireLock(path);
  await again();
});
