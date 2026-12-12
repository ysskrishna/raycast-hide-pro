import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { emptyState, readState, statePath, writeState } from '../lib/state.js';

test('state file round trip', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'raycast-hide-pro-'));
  const path = join(dir, 'nested', 'state.json');
  assert.equal(statePath({ RAYCAST_HIDE_PRO_STATE: path }), path);
  assert.deepEqual(await readState(path), emptyState());

  const state = {
    ...emptyState(),
    raycastVersion: '2.16.2.0',
    updatedAt: '2026-12-12T00:00:00.000Z',
    disabled: [{ extension: 'ai', command: 'openAiChat', title: 'AI Chat' }],
  };
  await writeState(state, path);
  assert.deepEqual(await readState(path), state);
  assert.deepEqual(await readdir(join(dir, 'nested')), ['state.json']);

  await writeFile(path, JSON.stringify({ version: 99, disabled: [] }));
  await assert.rejects(readState(path), /Unsupported state file/);
});
