import assert from 'node:assert/strict';
import { access, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { acquireLock, LockError } from '../lib/lock.js';

test('the lock keeps a second run out and is taken over from a crashed run', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'raycast-hide-pro-')), 'nested', 'state.json.lock');
  const release = await acquireLock(path);
  await assert.rejects(acquireLock(path), LockError);
  await release();
  await assert.rejects(access(path), { code: 'ENOENT' });

  // Runs racing for a lock left by a crashed run: exactly one gets it. No
  // process has this id, so the lock is stale.
  for (let round = 0; round < 20; round++) {
    await writeFile(path, '99999999 crashed\n');
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => acquireLock(path)));
    const owners = results.filter((result) => result.status === 'fulfilled');
    assert.equal(owners.length, 1, `round ${round}`);
    for (const result of results) {
      if (result.status === 'rejected') assert.ok(result.reason instanceof LockError, result.reason);
    }
    await assert.rejects(acquireLock(path), LockError);
    await owners[0].value();
  }
  assert.deepEqual(await readdir(dirname(path)), []);
});
