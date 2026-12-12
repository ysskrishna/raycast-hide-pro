// Finds Raycast.app, reads its version and resolves the bundled backend file.

import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const BACKEND_PATH =
  'Contents/Resources/macos-app_RaycastDesktopApp.bundle/Contents/Resources/backend/index.mjs';

export const SUPPORTED_MAJOR = 2;

export class UnsupportedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsupportedError';
  }
}

export function candidateApps(home = homedir()) {
  return ['/Applications/Raycast.app', join(home, 'Applications', 'Raycast.app')];
}

export const BUNDLE_ID = 'com.raycast.macos';

// Asks Spotlight for Raycast installs outside the usual folders. Returns []
// when mdfind is missing, fails or finds nothing.
export async function spotlightApps() {
  try {
    const { stdout } = await execFileAsync('mdfind', [`kMDItemCFBundleIdentifier == '${BUNDLE_ID}'`]);
    return stdout.split('\n').map((line) => line.trim()).filter((line) => line.endsWith('.app'));
  } catch {
    return [];
  }
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

// Reads CFBundleShortVersionString from an XML Info.plist, falling back to
// plutil for binary plists.
export async function readVersion(appPath) {
  const plist = join(appPath, 'Contents', 'Info.plist');
  const text = await readFile(plist, 'utf8');
  const match = text.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
  if (match) return match[1].trim();
  const { stdout } = await execFileAsync('plutil', [
    '-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', plist,
  ]);
  return stdout.trim();
}

export function majorVersion(version) {
  const major = Number.parseInt(String(version).split('.')[0], 10);
  return Number.isNaN(major) ? undefined : major;
}

async function firstExisting(paths) {
  for (const candidate of paths) {
    if (await exists(candidate)) return candidate;
  }
  return undefined;
}

// Returns { appPath, version, bundlePath } or throws UnsupportedError.
// Checks the usual folders first, then asks Spotlight.
export async function locate({ appPaths = candidateApps(), findApps = spotlightApps } = {}) {
  const appPath = (await firstExisting(appPaths)) ?? (await firstExisting(await findApps()));
  if (!appPath) {
    throw new UnsupportedError(
      `Raycast.app not found. Looked in ${appPaths.join(', ')} and asked Spotlight for ${BUNDLE_ID}.`,
    );
  }

  const version = await readVersion(appPath);
  const major = majorVersion(version);
  if (major !== SUPPORTED_MAJOR) {
    throw new UnsupportedError(
      `Raycast ${version} at ${appPath} is not supported. raycast-hide-pro supports Raycast ${SUPPORTED_MAJOR}.x only.`,
    );
  }

  const bundlePath = join(appPath, BACKEND_PATH);
  if (!(await exists(bundlePath))) {
    throw new UnsupportedError(
      `Raycast ${version} at ${appPath} has an unknown layout: ${BACKEND_PATH} is missing.`,
    );
  }

  return { appPath, version, bundlePath };
}
