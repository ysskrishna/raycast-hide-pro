import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BACKEND_PATH, locate, UnsupportedError } from '../lib/locate.js';

test('falls back to Spotlight when Raycast is outside the usual folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'raycast-hide-pro-'));
  const app = join(root, 'Tools', 'Raycast.app');
  await mkdir(join(app, BACKEND_PATH, '..'), { recursive: true });
  await writeFile(join(app, BACKEND_PATH), '');
  await writeFile(
    join(app, 'Contents', 'Info.plist'),
    '<plist><dict><key>CFBundleShortVersionString</key><string>2.16.2.0</string></dict></plist>',
  );
  const missing = [join(root, 'Applications', 'Raycast.app')];

  assert.deepEqual(await locate({ appPaths: missing, findApps: async () => [app] }), {
    appPath: app,
    version: '2.16.2.0',
    bundlePath: join(app, BACKEND_PATH),
  });
  await assert.rejects(locate({ appPaths: missing, findApps: async () => [] }), UnsupportedError);
});
