// Builds the list of commands apply would disable from a scan report.

export class PlanError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PlanError';
  }
}

// A selector is an extension key ("ai") or extension/command ("ai/openAiChat").
function matches(selector, ext, cmd) {
  const [extension, command] = selector.split('/');
  return extension === ext.key && (command === undefined || command === cmd.key);
}

// One or two non-empty keys separated by a single slash.
const SELECTOR = /^[^/\s]+(?:\/[^/\s]+)?$/;

function checkSelectors(report, selectors, flag) {
  for (const selector of selectors) {
    if (!SELECTOR.test(selector)) {
      throw new PlanError(`${flag} ${selector} is not a valid selector; use <extension> or <extension>/<command>`);
    }
    const known = report.extensions.some((ext) => ext.commands.some((cmd) => matches(selector, ext, cmd)));
    if (!known) throw new PlanError(`${flag} ${selector} matches no extension or command in the scan`);
  }
}

// Returns { commands, skippedUnknown }. Pro commands marked "?" (inferred, not
// confirmed) are skipped unless allUnknown is set.
export function buildPlan(report, { include = [], exclude = [], allUnknown = false } = {}) {
  checkSelectors(report, include, '--include');
  checkSelectors(report, exclude, '--exclude');

  const commands = [];
  const skippedUnknown = [];
  for (const ext of report.extensions) {
    for (const cmd of ext.commands) {
      if (!cmd.pro) continue;
      if (include.length > 0 && !include.some((s) => matches(s, ext, cmd))) continue;
      if (exclude.some((s) => matches(s, ext, cmd))) continue;
      const entry = {
        extension: ext.key,
        extensionTitle: ext.title,
        command: cmd.key,
        title: cmd.title,
        ...(cmd.subtitle ? { subtitle: cmd.subtitle } : {}),
        proReason: cmd.proReason,
      };
      if (cmd.unresolved || cmd.unverified) {
        entry.unknown = true;
        if (!allUnknown) {
          skippedUnknown.push(entry);
          continue;
        }
      }
      commands.push(entry);
    }
  }
  return { commands, skippedUnknown };
}
