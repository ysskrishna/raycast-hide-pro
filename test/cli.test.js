import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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
