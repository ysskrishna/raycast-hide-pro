import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proReason } from '../lib/pro-rule.js';

const builtin = (key) => ({ key, source: 'builtin' });
const store = (key) => ({ key, source: 'store' });

test('proReason follows the Pro rule', () => {
  const cases = [
    [{ key: 'openQuickAi', proFeature: 'quick-ai' }, builtin('ai'), 'quick-ai'],
    [{ key: 'openAiChat' }, builtin('ai'), 'ai-chat'],
    [{ key: 'webAiExtension', type: 'ai-extension-command' }, builtin('ai'), 'ai-extension'],
    [{ key: 'ai-extension', type: 'ai-extension-command' }, store('weather'), 'ai-extension'],
    [{ key: 'create' }, builtin('notes'), 'notes-limit'],
    [{ key: 'createDaily' }, builtin('notes'), 'notes-limit'],
    [{ key: 'open' }, builtin('notes'), null],
    [{ key: 'create' }, store('notes'), null],
    [{ key: 'search', type: 'view-command' }, builtin('contacts'), null],
  ];
  for (const [command, extension, expected] of cases) {
    assert.equal(proReason(command, extension), expected, `${extension.key}.${command.key}`);
  }
});
