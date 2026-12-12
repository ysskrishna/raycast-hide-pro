import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { availableDriver, createFakeDriver } from '../lib/apply/driver.js';
import { buildPlan } from '../lib/apply/plan.js';
import { applyPlan, undoState } from '../lib/apply/run.js';
import { createSettingsDriver } from '../lib/apply/settings-driver.js';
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

test('an interrupted apply keeps its record, and undo turns it back on only when asked', async () => {
  const plan = buildPlan(report, { include: ['ai/chat'] });
  const boom = () => {
    throw new Error('boom');
  };
  const pending = async (path) => (await readState(path)).disabled.map((e) => [e.command, e.pending]);
  // Runs apply with one failure injected, then stops failing and clears the
  // record of driver changes.
  const interrupt = async (failure) => {
    const path = await tempState();
    const ctl = { failing: true, toggled: false, sets: [] };
    const { save, ...hooks } = failure(ctl);
    const guard = (hook) => (...args) => ctl.failing && hook?.(...args);
    const driver = createFakeDriver({
      onRead: guard(hooks.onRead),
      onSet: async (...args) => {
        ctl.sets.push(args);
        await guard(hooks.onSet)(...args);
      },
      afterSet: async (...args) => {
        ctl.toggled = true;
        await guard(hooks.afterSet)(...args);
      },
    });
    await assert.rejects(applyPlan({ plan, driver, path, ...(save && { save }) }), /boom/);
    assert.deepEqual(await pending(path), [['chat', true]]);
    ctl.failing = false;
    ctl.sets.length = 0;
    return { path, driver, ctl };
  };

  const failures = {
    'verification read throws': (ctl) => ({ onRead: () => ctl.toggled && boom() }),
    'setEnabled throws after toggling': () => ({ afterSet: boom }),
    'state write after the change fails': (ctl) => ({ save: (...args) => (ctl.toggled ? boom() : writeState(...args)) }),
    // The tool never changed it, then the user turned it off by hand.
    'setEnabled throws before toggling': () => ({ onSet: boom, userTurnsOff: true }),
  };
  for (const [name, failure] of Object.entries(failures)) {
    const { path, driver, ctl } = await interrupt(failure);
    if (failure(ctl).userTurnsOff) {
      assert.deepEqual(driver.disabledIds(), [], name);
      await driver.setEnabled(plan.commands[0], false);
      ctl.sets.length = 0;
    }
    assert.deepEqual(driver.disabledIds(), ['ai/chat'], name);

    // Off with a pending record is unresolved: apply neither claims nor touches it.
    const applied = await applyPlan({ plan, driver, path });
    assert.deepEqual([applied.disabled, applied.unresolved.map((e) => e.command)], [[], ['chat']], name);
    const undone = await undoState({ driver, path });
    assert.deepEqual([undone.enabled, undone.unresolved.map((e) => e.command)], [[], ['chat']], name);
    assert.deepEqual([ctl.sets, await pending(path)], [[], [['chat', true]]], name);

    const forced = await undoState({ driver, path, includeUnresolved: true });
    assert.deepEqual(forced.enabled.map((e) => e.command), ['chat'], name);
    assert.deepEqual([driver.disabledIds(), await pending(path)], [[], []], name);
  }

  // A pending command that is still on was never changed: the record is dropped.
  const { path, driver, ctl } = await interrupt(() => ({ onSet: boom }));
  assert.deepEqual(await undoState({ driver, path }), { enabled: [], unresolved: [] });
  assert.deepEqual([ctl.sets, await pending(path)], [[], []]);
  const rerun = await interrupt(() => ({ onSet: boom }));
  const applied = await applyPlan({ plan, driver: rerun.driver, path: rerun.path });
  assert.deepEqual(applied.disabled.map((e) => e.command), ['chat']);
  assert.deepEqual(await pending(rerun.path), [['chat', undefined]]);

  // If the pending entry cannot be saved, nothing is changed at all.
  const untouched = createFakeDriver({ onSet: () => assert.fail('must not toggle') });
  await assert.rejects(applyPlan({ plan, driver: untouched, path: await tempState(), save: boom }), /boom/);
  assert.deepEqual(untouched.disabledIds(), []);
});

test('undo can be limited to some of the disabled commands', async () => {
  const path = await tempState();
  const driver = createFakeDriver();
  await applyPlan({ plan: buildPlan(report), driver, path });
  const select = (entry) => entry.command === 'quick';
  const { enabled } = await undoState({ driver, path, select });
  assert.deepEqual(enabled.map((entry) => entry.command), ['quick']);
  assert.deepEqual(driver.disabledIds(), ['ai/chat', 'notes/create']);
  assert.deepEqual((await readState(path)).disabled.map((entry) => entry.command), ['chat', 'create']);
});

test('the Settings driver explains missing access, reuses a fresh read and can be stopped', async () => {
  assert.equal((await availableDriver({ platform: 'linux', env: {} })).reason, 'it needs macOS');

  const calls = [];
  let permission = { trusted: false, running: true };
  const run = async (action, input, { signal } = {}) => {
    calls.push([action, input]);
    if (action === 'permission') return permission;
    if (action === 'set-enabled' && input.enabled) {
      // Stands for a script that runs until it is killed.
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      throw new Error('killed');
    }
    if (action === 'is-enabled') return { enabled: true };
    return { ok: true, message: 'open' };
  };
  const driver = createSettingsDriver({ run });
  const status = await driver.check();
  assert.equal(status.ok, false);
  assert.match(status.message, /System Settings > Privacy & Security > Accessibility/);
  assert.deepEqual(calls.map(([action]) => action), ['permission']);
  permission = { trusted: true, running: true };
  assert.deepEqual(await driver.check(), { ok: true, message: 'open' });

  const cmd = { extension: 'ai', extensionTitle: 'AI', command: 'chat', title: 'AI Chat' };
  await driver.isEnabled(cmd);
  await driver.setEnabled(cmd, false);
  await driver.setEnabled(cmd, false);
  const sets = calls.filter(([action]) => action === 'set-enabled').map(([, input]) => input.current);
  assert.deepEqual(sets, [true, undefined]);

  // Stopping kills the running action, starts no other, and still closes.
  const running = driver.setEnabled(cmd, true);
  await driver.cancel();
  await assert.rejects(running, /killed/);
  const count = calls.length;
  await assert.rejects(driver.isEnabled(cmd), /stopped/);
  assert.equal(calls.length, count);
  await driver.close();
  assert.equal(calls.at(-1)[0], 'close');
});
