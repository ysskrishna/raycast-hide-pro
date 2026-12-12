import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { availableDriver, createFakeDriver } from '../lib/apply/driver.js';
import { buildPlan } from '../lib/apply/plan.js';
import { applyPlan, DriverError, ReadError, retryCommand, undoState } from '../lib/apply/run.js';
import { createSettingsDriver, runScript } from '../lib/apply/settings-driver.js';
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
  assert.deepEqual(await undoState({ driver, path }), { enabled: [], unresolved: [], skipped: [] });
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

test('undo can be limited, and a command that cannot be read is skipped by apply and undo', async () => {
  const path = await tempState();
  let unreadable = 'quick';
  const onRead = (cmd) => {
    if (cmd.command === unreadable) throw new ReadError('cannot read');
  };
  const driver = createFakeDriver({ onRead });
  // Apply goes on past the unreadable command and leaves it on and unrecorded.
  const applied = await applyPlan({ plan: buildPlan(report), driver, path });
  assert.deepEqual(applied.disabled.map((cmd) => cmd.command), ['chat', 'create']);
  assert.deepEqual(applied.skipped.map((cmd) => [cmd.command, cmd.reason]), [['quick', 'cannot read']]);
  // The printed retry keeps the options that pick commands, so it covers the
  // skipped one, and leaves out --yes and --exclude.
  const options = { yes: true, exclude: ['notes'], 'all-unknown': true, 'extensions-dir': "/my ext's" };
  assert.equal(
    retryCommand('apply', options, applied.skipped),
    "raycast-hide-pro apply --extensions-dir '/my ext'\\''s' --all-unknown --include ai/quick",
  );
  assert.deepEqual(driver.disabledIds(), ['ai/chat', 'notes/create']);

  unreadable = 'create';
  const again = await applyPlan({ plan: buildPlan(report), driver, path });
  assert.deepEqual(again.disabled.map((cmd) => cmd.command), ['quick']);
  // Undo keeps the entry it cannot read and restores the rest.
  const undone = await undoState({ driver, path });
  assert.deepEqual(undone.enabled.map((entry) => entry.command), ['chat', 'quick']);
  assert.deepEqual(undone.skipped.map((entry) => entry.command), ['create']);
  assert.equal(
    retryCommand('undo', { 'include-unresolved': true, include: ['notes'] }, undone.skipped),
    'raycast-hide-pro undo --include-unresolved --include notes/create',
  );
  assert.deepEqual((await readState(path)).disabled.map((entry) => entry.command), ['create']);

  // Three unreadable commands in a row stop the run, with what was done so
  // far on the error; a good read in between starts the count again.
  const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  const many = { extensions: [{ key: 'x', title: 'X', commands: keys.map((key) => command(key, key)) }] };
  const fresh = await tempState();
  const flaky = createFakeDriver({
    onRead: (cmd) => {
      if (cmd.command !== 'c') throw new ReadError(`cannot read ${cmd.command}`);
    },
  });
  const stop = await applyPlan({ plan: buildPlan(many), driver: flaky, path: fresh }).catch((error) => error);
  assert.ok(stop instanceof DriverError && !(stop instanceof ReadError));
  assert.match(stop.message, /could not read 3 commands in a row\b.*cannot read f/);
  assert.deepEqual(stop.result.disabled.map((cmd) => cmd.command), ['c']);
  assert.deepEqual(stop.result.skipped.map((cmd) => cmd.command), ['a', 'b', 'd', 'e', 'f']);
  assert.deepEqual(flaky.disabledIds(), ['x/c']);
  assert.deepEqual((await readState(fresh)).disabled.map((entry) => [entry.command, entry.pending]), [['c', undefined]]);

  // A read that says Raycast is gone stops apply and undo at once, with its
  // own message and what was done so far on the error.
  const gone = new DriverError('Raycast Settings: Raycast is not running.');
  const fatal = createFakeDriver({
    onRead: (cmd) => {
      if (cmd.command === 'b') throw new ReadError('cannot read b');
      if (cmd.command === 'c') throw gone;
    },
  });
  const quit = await tempState();
  const stopped = await applyPlan({ plan: buildPlan(many), driver: fatal, path: quit }).catch((error) => error);
  assert.equal(stopped, gone);
  assert.deepEqual(stopped.result.disabled.map((cmd) => cmd.command), ['a']);
  assert.deepEqual(stopped.result.skipped.map((cmd) => cmd.command), ['b']);
  delete gone.result;
  const saved = await readState(quit);
  saved.disabled.push(...['b', 'c', 'd'].map((key) => ({ extension: 'x', extensionTitle: 'X', command: key, title: key })));
  await writeState(saved, quit);
  const halted = await undoState({ driver: fatal, path: quit }).catch((error) => error);
  assert.equal(halted, gone);
  assert.deepEqual(halted.result.enabled.map((entry) => entry.command), ['a']);
  assert.deepEqual(halted.result.skipped.map((entry) => entry.command), ['b']);
  assert.deepEqual((await readState(quit)).disabled.map((entry) => entry.command), ['b', 'c', 'd']);

  unreadable = null;
  await applyPlan({ plan: buildPlan(report), driver, path });
  const select = (entry) => entry.command === 'quick';
  const { enabled } = await undoState({ driver, path, select });
  assert.deepEqual(enabled.map((entry) => entry.command), ['quick']);
  assert.deepEqual(driver.disabledIds(), ['ai/chat', 'notes/create']);
  assert.deepEqual((await readState(path)).disabled.map((entry) => entry.command), ['create', 'chat']);
});

test('the Settings driver explains missing access, retries reads, reuses a fresh read and can be stopped', async () => {
  assert.equal((await availableDriver({ platform: 'linux', env: {} })).reason, 'it needs macOS');

  const calls = [];
  let permission = { trusted: false, running: true };
  let readFailures = 0;
  const run = async (action, input, { signal } = {}) => {
    calls.push([action, input]);
    if (action === 'permission') return permission;
    if (action === 'is-enabled' && input.title === 'Gone') throw new DriverError('Raycast Settings: Raycast is not running.');
    if (action === 'is-enabled' && readFailures > 0) {
      readFailures--;
      throw new Error('the Raycast launcher closed');
    }
    if (action === 'set-enabled' && input.enabled) {
      // Stands for a script that runs until it is killed.
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      throw new Error('killed');
    }
    if (action === 'is-enabled') return { enabled: true };
    return { ok: true, message: 'open' };
  };
  const driver = createSettingsDriver({ run, retryPauseMs: 0 });
  const status = await driver.check();
  assert.equal(status.ok, false);
  assert.match(status.message, /System Settings > Privacy & Security > Accessibility/);
  assert.deepEqual(calls.map(([action]) => action), ['permission']);
  permission = { trusted: true, running: true };
  assert.deepEqual(await driver.check(), { ok: true, message: 'open' });

  const cmd = { extension: 'ai', extensionTitle: 'AI', command: 'chat', title: 'AI Chat' };
  // A failed read is tried twice more, bringing Raycast back first.
  const reads = () => calls.filter(([action]) => action === 'is-enabled').map(([, input]) => Boolean(input.retry));
  readFailures = 2;
  assert.equal(await driver.isEnabled(cmd), true);
  assert.deepEqual(reads(), [false, true, true]);
  readFailures = 3;
  await assert.rejects(driver.isEnabled(cmd), (error) => error instanceof ReadError && /launcher closed/.test(error.message));
  // A failure no retry can fix stops the run at once.
  calls.length = 0;
  const gone = driver.isEnabled({ ...cmd, title: 'Gone' });
  await assert.rejects(gone, (error) => !(error instanceof ReadError) && /not running/.test(error.message));
  assert.equal(calls.length, 1);
  calls.length = 0;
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

  // cancel waits for the script process itself to exit, also one that takes
  // its time after SIGTERM or ignores it, so close and the lock release that
  // follow it never overlap a running script.
  const cases = [
    { onTerm: 'setTimeout(() => process.exit(0), 300)', killAfterMs: 2000, exits: true },
    { onTerm: '{}', killAfterMs: 200, exits: false },
  ];
  for (const { onTerm, killAfterMs, exits } of cases) {
    // Each case gets its own files, so it only ever sees its own child.
    const dir = await mkdtemp(join(tmpdir(), 'raycast-hide-pro-'));
    const marker = join(dir, 'exited');
    const ready = join(dir, 'ready');
    const child = [
      process.execPath,
      '-e',
      `const fs = require('fs');
       process.on('exit', () => fs.writeFileSync(${JSON.stringify(marker)}, 'yes'));
       process.on('SIGTERM', () => ${onTerm});
       fs.writeFileSync(${JSON.stringify(ready)}, String(process.pid));
       setInterval(() => {}, 1000);`,
    ];
    const slow = createSettingsDriver({
      run: (action, input, opts) => runScript(action, input, { ...opts, command: child, killAfterMs }),
    });
    const order = [];
    const pending = slow.setEnabled(cmd, false).catch((error) => order.push(error.message));
    const pid = Number(await waitFor(() => readFile(ready, 'utf8')));
    try {
      // Fails instead of hanging if the child is never made to exit.
      let timer;
      const late = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('cancel did not finish within 5s')), 5000);
      });
      await Promise.race([slow.cancel(), late]).finally(() => clearTimeout(timer));
      order.push('cancelled');
      await pending;
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    } finally {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Already gone, as it should be.
      }
    }
    assert.deepEqual(order, ['Raycast Settings: the run was stopped', 'cancelled']);
    // It exited by itself, not by SIGKILL, when it acknowledged SIGTERM.
    if (exits) assert.equal(await readFile(marker, 'utf8'), 'yes');
  }
});

// Polls fn until it resolves, for up to 5s.
async function waitFor(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i === 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}
