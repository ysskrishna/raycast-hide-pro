import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const path = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const args = [
  path('../bin/cli.js'), 'scan',
  '--bundle', path('./fixtures/backend.mjs'),
  '--extensions-dir', path('./fixtures/extensions'),
];

test('scan lists visible commands and marks Pro ones', async () => {
  const { stdout } = await run(process.execPath, [...args, '--json']);
  const report = JSON.parse(stdout);
  assert.deepEqual(report.summary, {
    builtinExtensions: 7,
    storeExtensions: 1,
    extensions: 5,
    commands: 17,
    proCommands: 8,
    hiddenCommands: 6,
  });
  const store = report.extensions.find((ext) => ext.source === 'store');
  assert.deepEqual(store.commands.at(-1), {
    key: 'ai-extension',
    title: 'Ask Weather Demo',
    subtitle: '@weather-demo',
    type: 'ai-extension-command',
    pro: true,
    proReason: 'ai-extension',
    unverified: true,
  });

  const { stdout: table } = await run(process.execPath, [...args, '--pro-only']);
  assert.match(table, /^ {2}PRO {2}AI Chat +ai-chat$/m);
  assert.doesNotMatch(table, /Open Notes|Free [ABC]/);
  assert.match(table, /^ {2}PRO {2}Maybe Pro +pro-feature \?$/m);
});

test('scan fails on a bundle with no built-in extensions', async () => {
  const bundle = path('./fixtures/empty-bundle.mjs');
  for (const command of ['scan', 'doctor']) {
    const error = await run(process.execPath, [path('../bin/cli.js'), command, '--bundle', bundle]).then(
      () => assert.fail(`${command} should exit non-zero`),
      (err) => err,
    );
    assert.equal(error.code, 1, command);
    assert.match(error.stdout + error.stderr, /Unsupported Raycast bundle layout: found no built-in extensions/);
  }
});

test('apply --dry-run prints the plan; apply and undo stop without a driver', async () => {
  const state = join(await mkdtemp(join(tmpdir(), 'raycast-hide-pro-')), 'state.json');
  const env = { ...process.env, RAYCAST_HIDE_PRO_STATE: state, RAYCAST_HIDE_PRO_DRIVER: 'none' };
  const apply = [path('../bin/cli.js'), 'apply', ...args.slice(2)];

  const { stdout } = await run(process.execPath, [...apply, '--dry-run', '--exclude', 'notes/create'], { env });
  assert.match(stdout, /^Would disable 5 commands that need Raycast Pro:$/m);
  assert.match(stdout, /^Skipped 2 Pro commands marked \?/m);
  assert.doesNotMatch(stdout, /Create Note|Maybe Pro|Ask Weather Demo/);

  for (const command of [apply, [path('../bin/cli.js'), 'undo']]) {
    const error = await run(process.execPath, command, { env }).then(() => assert.fail('should fail'), (err) => err);
    assert.equal(error.code, 1);
    assert.match(error.stderr, /Cannot change Raycast settings here: RAYCAST_HIDE_PRO_DRIVER is none/);
  }
  await assert.rejects(access(state), { code: 'ENOENT' });
});
