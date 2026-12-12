// Reads installed store and development extension manifests
// (<extensions dir>/<id>/package.json) and lists their commands.

import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function defaultExtensionsDir(home = homedir()) {
  return join(home, '.config', 'raycast', 'extensions');
}

async function readManifest(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

// An extension that declares AI tools gets an "Ask @name" command in root
// search. That command is inferred from the manifest, so it is flagged as
// unverified.
export function extensionFromManifest(manifest, dir) {
  if (!manifest || typeof manifest.name !== 'string' || !Array.isArray(manifest.commands)) {
    return null;
  }
  const title = manifest.title ?? manifest.name;
  const commands = manifest.commands
    .filter((cmd) => cmd && typeof cmd.name === 'string')
    .map((cmd) => ({
      key: cmd.name,
      title: cmd.title ?? cmd.name,
      ...(cmd.subtitle ? { subtitle: cmd.subtitle } : {}),
      type: cmd.mode ?? 'view',
      visible: true,
    }));
  if (Array.isArray(manifest.tools) && manifest.tools.length > 0) {
    commands.push({
      key: 'ai-extension',
      title: `Ask ${title}`,
      subtitle: `@${manifest.name}`,
      type: 'ai-extension-command',
      visible: true,
      unverified: true,
    });
  }
  return { key: manifest.name, title, source: 'store', dir, visible: true, commands };
}

export async function loadStoreExtensions(dir = defaultExtensionsDir()) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const extensions = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    const extension = extensionFromManifest(await readManifest(join(path, 'package.json')), path);
    if (extension) extensions.push(extension);
  }
  return extensions.sort((a, b) => a.title.localeCompare(b.title));
}
