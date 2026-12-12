// The Pro rule, mirroring how Raycast badges root search items as Pro.
// Pure: takes plain command and extension objects, returns a reason or null.

const AI_CHAT = { extension: 'ai', command: 'openAiChat' };
const NOTES_LIMITED = new Set(['create', 'createDaily']);

export function proReason(command, extension) {
  if (command.proFeature) {
    return typeof command.proFeature === 'string' ? command.proFeature : 'pro-feature';
  }
  if (command.type === 'ai-extension-command') return 'ai-extension';
  // The AI Chat and Notes checks match built-in ids only, not store extensions
  // that happen to use the same names.
  if (extension.source === 'store') return null;
  if (extension.key === AI_CHAT.extension && command.key === AI_CHAT.command) return 'ai-chat';
  if (extension.key === 'notes' && NOTES_LIMITED.has(command.key)) return 'notes-limit';
  return null;
}

export function isPro(command, extension) {
  return proReason(command, extension) !== null;
}
