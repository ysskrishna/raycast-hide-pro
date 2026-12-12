import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadBuiltins } from '../lib/builtins.js';

const fixture = fileURLToPath(new URL('./fixtures/backend.mjs', import.meta.url));

test('parses extensions by shape and resolves macOS visibility', async () => {
  const extensions = await loadBuiltins(fixture);
  const byKey = Object.fromEntries(extensions.map((ext) => [ext.key, ext]));

  assert.deepEqual(Object.keys(byKey), [
    'ai', 'notes', 'preferences', 'windows-run', 'contacts', 'trial-nudges', 'raycast-debug',
  ]);
  assert.deepEqual(
    extensions.filter((ext) => !ext.visible).map((ext) => [ext.key, ext.hiddenReason]),
    [
      ['windows-run', 'not-on-macos'],
      ['trial-nudges', 'hidden-from-settings'],
      ['raycast-debug', 'availability:internal'],
    ],
  );

  const visible = (ext) => ext.commands.filter((cmd) => cmd.visible).map((cmd) => cmd.title);
  assert.deepEqual(visible(byKey.ai), ['AI Chat', 'Quick AI', 'Show Usage', 'Ask Web']);
  assert.deepEqual(visible(byKey.preferences), [
    'Open Settings', 'Translate to ...', 'Free A', 'Free B', 'Free C', 'Maybe Pro',
  ]);
  assert.deepEqual(visible(byKey.contacts), ['Search Contacts']);

  assert.equal(byKey.preferences.title, 'System Settings');
  assert.equal(byKey['raycast-debug'].commands[0].title, 'Test');
  const showUsage = byKey.ai.commands.find((cmd) => cmd.key === 'showUsage');
  assert.deepEqual(showUsage.unresolved, ['availability']);
  const internalTool = byKey.ai.commands.find((cmd) => cmd.key === 'internalTool');
  assert.equal(internalTool.hiddenReason, 'availability:internal');

  const pref = Object.fromEntries(byKey.preferences.commands.map((cmd) => [cmd.key, cmd]));
  for (const key of ['freeA', 'freeB', 'freeC']) assert.equal(pref[key].proFeature, undefined, key);
  assert.equal(pref.quickTranslate.proFeature, 'translator');
  assert.equal(pref.maybe.proFeature, true);
  assert.deepEqual(pref.maybe.unresolved, ['proFeature']);
});
