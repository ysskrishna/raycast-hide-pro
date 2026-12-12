// A lock file next to the state file, so two runs never change Raycast at the
// same time. It holds the owner's process id and a random token. A lock whose
// process is gone was left by a run that crashed and is taken over.
//
// The lock is written to a private file first and then hard-linked into place,
// which fails if a lock exists, so a lock is never seen half written. To take
// over a stale lock, a run first hard-links it to a claim name made from its
// content. Only one run can create that claim, and the claim shows which lock
// it was made from, so a stale lock is deleted once, by one run, and a fresh
// lock is never deleted in its place.

import { createHash, randomBytes } from 'node:crypto';
import { link, mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export class LockError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LockError';
  }
}

const ATTEMPTS = 20;
// A claim this old was left by a run that crashed while taking over a lock.
const CLAIM_EXPIRES_MS = 30_000;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

const read = (path) => readFile(path, 'utf8').catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(error)));

const ownerOf = (content) => {
  const pid = Number.parseInt(content, 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
};

// Deletes the stale lock if this run is the one that claims it. Other runs
// leave it alone and try again once it is gone.
async function removeStale(path, stale) {
  const claim = `${path}.stale-${createHash('sha256').update(stale).digest('hex').slice(0, 16)}`;
  try {
    await link(path, claim);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    if (error.code !== 'EEXIST') throw error;
    // The claim shares the stale lock's file, so its age is when it was linked.
    const age = Date.now() - (await stat(claim).then((s) => s.ctimeMs, () => Date.now()));
    if (age > CLAIM_EXPIRES_MS) await unlink(claim).catch(() => {});
    await pause(10);
    return;
  }
  // The claim links whatever the lock path held at that moment. Only when that
  // is still the stale lock may this run delete it; nobody else can until the
  // claim is gone.
  if ((await read(claim)) === stale) await unlink(path).catch(() => {});
  await unlink(claim).catch(() => {});
}

// Takes the lock and returns a function that releases it.
export async function acquireLock(path) {
  await mkdir(dirname(path), { recursive: true });
  const token = randomBytes(8).toString('hex');
  const content = `${process.pid} ${token}\n`;
  const draft = `${path}.${token}`;
  await writeFile(draft, content, { flag: 'wx' });
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      try {
        await link(draft, path);
        return releaser(path, content);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      const held = await read(path);
      if (held === null) continue;
      const pid = ownerOf(held);
      if (pid === null) {
        throw new LockError(`Cannot read the lock ${path}. Remove it if no raycast-hide-pro run is active.`);
      }
      if (running(pid)) {
        throw new LockError(
          `Another raycast-hide-pro run (process ${pid}) is changing Raycast. Wait for it to finish and try again.`,
        );
      }
      await removeStale(path, held);
    }
  } finally {
    await unlink(draft).catch(() => {});
  }
  throw new LockError(`Cannot take the lock ${path}. Remove it if no raycast-hide-pro run is active.`);
}

// Deletes the lock only while it is still this run's own.
function releaser(path, content) {
  let held = true;
  return async () => {
    if (!held) return;
    held = false;
    if ((await read(path).catch(() => null)) === content) await unlink(path).catch(() => {});
  };
}
