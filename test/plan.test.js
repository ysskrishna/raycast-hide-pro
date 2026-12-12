import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlan } from '../lib/apply/plan.js';

const report = {
  extensions: [
    {
      key: 'ai',
      title: 'AI',
      commands: [
        { key: 'openAiChat', title: 'AI Chat', pro: true, proReason: 'ai-chat' },
        { key: 'quick', title: 'Quick AI', pro: true, proReason: 'quick-ai' },
        { key: 'models', title: 'Manage Models', pro: false },
      ],
    },
    {
      key: 'notes',
      title: 'Notes',
      commands: [{ key: 'create', title: 'Create Note', pro: true, proReason: 'notes-limit' }],
    },
    {
      key: 'weather',
      title: 'Weather',
      commands: [{ key: 'ai-extension', title: 'Ask Weather', pro: true, proReason: 'ai-extension', unverified: true }],
    },
  ],
};
const ids = (plan) => plan.commands.map((cmd) => `${cmd.extension}/${cmd.command}`);

test('plan picks Pro commands and honours include, exclude and unknowns', () => {
  const plan = buildPlan(report);
  assert.deepEqual(ids(plan), ['ai/openAiChat', 'ai/quick', 'notes/create']);
  assert.deepEqual(plan.skippedUnknown.map((cmd) => cmd.title), ['Ask Weather']);

  assert.deepEqual(ids(buildPlan(report, { allUnknown: true })).at(-1), 'weather/ai-extension');
  assert.deepEqual(ids(buildPlan(report, { include: ['ai'] })), ['ai/openAiChat', 'ai/quick']);
  assert.deepEqual(ids(buildPlan(report, { exclude: ['ai/quick', 'notes'] })), ['ai/openAiChat']);
  assert.deepEqual(ids(buildPlan(report, { include: ['ai/models'] })), []);

  assert.throws(() => buildPlan(report, { exclude: ['ai/nope'] }), /--exclude ai\/nope matches no/);
  for (const selector of ['ai/openAiChat/typo', 'ai/', '/openAiChat', '']) {
    assert.throws(() => buildPlan(report, { include: [selector] }), /is not a valid selector/, selector);
  }
});
