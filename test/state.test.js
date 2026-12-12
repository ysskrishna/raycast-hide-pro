import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createFakeDriver } from '../lib/apply/driver.js';
import { applyPlan, undoState } from '../lib/apply/run.js';
import { emptyState, readState, StateError, statePath, writeState } from '../lib/state.js';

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
  await assert.rejects(readState(path), /unsupported version 99/);
});

test('a malformed state file is rejected before any driver call', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'raycast-hide-pro-')), 'state.json');
  const valid = { extension: 'ai', extensionTitle: 'AI', command: 'chat', title: 'AI Chat' };
  const calls = [];
  const record = (name) => (...args) => calls.push([name, ...args]);
  const driver = createFakeDriver({ disabled: ['ai/chat'], onRead: record('read'), onSet: record('set') });
  const plan = { commands: [{ ...valid, proReason: 'ai-chat' }] };
  const broken = [
    '{ not json',
    JSON.stringify([]),
    JSON.stringify({ ...emptyState(), disabled: [valid, null] }),
    JSON.stringify({ ...emptyState(), disabled: [{ ...valid, title: '' }] }),
    JSON.stringify({ ...emptyState(), disabled: [valid, valid] }),
    JSON.stringify({ ...emptyState(), updatedAt: 5 }),
  ];
  for (const text of broken) {
    await writeFile(path, text);
    await assert.rejects(undoState({ driver, path }), StateError, text);
    await assert.rejects(applyPlan({ plan, driver, path }), StateError, text);
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(driver.disabledIds(), ['ai/chat']);
});
