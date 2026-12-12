import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createFakeDriver } from '../lib/apply/driver.js';
import { buildPlan } from '../lib/apply/plan.js';
import { applyPlan, undoState } from '../lib/apply/run.js';
import { readState } from '../lib/state.js';

const command = (key, title) => ({ key, title, pro: true, proReason: 'test' });
const report = {
  extensions: [
    { key: 'ai', title: 'AI', commands: [command('chat', 'AI Chat'), command('quick', 'Quick AI')] },
    { key: 'notes', title: 'Notes', commands: [command('create', 'Create Note')] },
  ],
};

test('apply records what it disabled and undo restores exactly that', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'raycast-hide-pro-')), 'state.json');
  // The user turned Create Note off themselves; undo must leave it off.
  const driver = createFakeDriver({ disabled: ['notes/create'] });
  const now = () => new Date('2026-12-12T00:00:00.000Z');

  const applied = await applyPlan({ plan: buildPlan(report), driver, raycastVersion: '2.16.2.0', path, now });
  assert.deepEqual(applied.alreadyDisabled.map((cmd) => cmd.command), ['create']);
  assert.deepEqual(driver.disabledIds(), ['ai/chat', 'ai/quick', 'notes/create']);
  assert.deepEqual(await readState(path), {
    version: 1,
    raycastVersion: '2.16.2.0',
    updatedAt: '2026-12-12T00:00:00.000Z',
    disabled: [
      { extension: 'ai', extensionTitle: 'AI', command: 'chat', title: 'AI Chat' },
      { extension: 'ai', extensionTitle: 'AI', command: 'quick', title: 'Quick AI' },
    ],
  });

  const undone = await undoState({ driver, path, now });
  assert.deepEqual(undone.enabled.map((cmd) => cmd.command), ['chat', 'quick']);
  assert.deepEqual(driver.disabledIds(), ['notes/create']);
  assert.deepEqual((await readState(path)).disabled, []);
});
