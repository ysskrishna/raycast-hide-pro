import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createFakeDriver } from '../lib/apply/driver.js';
import { buildPlan } from '../lib/apply/plan.js';
import { applyPlan, undoState } from '../lib/apply/run.js';
import { readState, writeState } from '../lib/state.js';

const tempState = async () => join(await mkdtemp(join(tmpdir(), 'raycast-hide-pro-')), 'state.json');
const command = (key, title) => ({ key, title, pro: true, proReason: 'test' });
const report = {
  extensions: [
    { key: 'ai', title: 'AI', commands: [command('chat', 'AI Chat'), command('quick', 'Quick AI')] },
    { key: 'notes', title: 'Notes', commands: [command('create', 'Create Note')] },
  ],
};

test('apply records what it disabled and undo restores exactly that', async () => {
  const path = await tempState();
  // Before each change, the state on disk must already list every command
  // this tool has touched, so a crash at any point can be undone.
  const onSet = async (cmd, enabled) => {
    const entries = (await readState(path)).disabled.map((e) => `${e.command}${e.pending ? ' (pending)' : ''}`);
    const expected = { chat: ['chat (pending)'], quick: ['chat', 'quick (pending)'] };
    assert.deepEqual(entries, enabled ? (cmd.command === 'chat' ? ['chat', 'quick'] : ['quick']) : expected[cmd.command]);
  };
  // The user turned Create Note off themselves; undo must leave it off.
  const driver = createFakeDriver({ disabled: ['notes/create'], onSet });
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

test('a change that fails halfway stays in the state file for undo', async () => {
  const plan = buildPlan(report, { include: ['ai/chat'] });
  const boom = () => {
    throw new Error('boom');
  };
  const failures = {
    'verification read throws': (state) => ({ onRead: () => state.toggled && boom() }),
    'setEnabled throws after toggling': () => ({ afterSet: boom }),
    'state write after the change fails': (state) => ({ save: (...args) => (state.toggled ? boom() : writeState(...args)) }),
  };
  for (const [name, failure] of Object.entries(failures)) {
    const path = await tempState();
    const state = { failing: true, toggled: false };
    const { save, ...hooks } = failure(state);
    const guard = (hook) => hook && ((...args) => state.failing && hook(...args));
    const driver = createFakeDriver({
      onRead: guard(hooks.onRead),
      afterSet: async (...args) => {
        state.toggled = true;
        await guard(hooks.afterSet)?.(...args);
      },
    });
    const run = applyPlan({ plan, driver, raycastVersion: '2.16.2.0', path, ...(save && { save }) });
    await assert.rejects(run, /boom/, name);
    assert.deepEqual(driver.disabledIds(), ['ai/chat'], name);
    assert.deepEqual((await readState(path)).disabled.map((e) => [e.command, e.pending]), [['chat', true]], name);

    state.failing = false;
    const undone = await undoState({ driver, path });
    assert.deepEqual(undone.enabled.map((cmd) => cmd.command), ['chat'], name);
    assert.deepEqual(driver.disabledIds(), [], name);
    assert.deepEqual((await readState(path)).disabled, [], name);
  }

  // If the pending entry cannot be saved, nothing is changed at all.
  const driver = createFakeDriver({ onSet: () => assert.fail('must not toggle') });
  await assert.rejects(applyPlan({ plan, driver, path: await tempState(), save: boom }), /boom/);
  assert.deepEqual(driver.disabledIds(), []);
});
