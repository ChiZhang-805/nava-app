import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadConfig } from '@capacitor/cli/dist/config.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = name => readFileSync(path.join(root, name), 'utf8');

test('Capacitor resolves the real migrated projects and packaged resource location', async () => {
  assert.equal(path.resolve(process.cwd()), path.resolve(root), 'Run platform checks from the canonical repository root');
  const config = await loadConfig();
  assert.equal(config.ios.nativeProjectDirAbs, path.join(root, 'apps/ios/App'));
  assert.equal(config.ios.nativeTargetDirAbs, path.join(root, 'apps/ios/App/App'));
  assert.equal(await config.ios.nativeXcodeWorkspaceDirAbs, path.join(root, 'apps/ios/App/App.xcworkspace'));
  assert.equal(await config.ios.webDirAbs, path.join(root, 'apps/ios/App/App/public'));
  assert.equal(config.android.platformDirAbs, path.join(root, 'apps/android-generic'));
  assert.equal(config.app.webDirAbs, path.join(root, 'dist'));
  assert.ok(existsSync(path.join(config.ios.nativeProjectDirAbs, 'Podfile')));
  assert.ok(existsSync(path.join(config.ios.nativeTargetDirAbs, 'NavaBridgeViewController.swift')));
});

test('canonical source roots and platform entries are unambiguous', () => {
  for (const retired of ['src', 'public', 'ios', 'native', 'android', 'supabase', 'scripts']) {
    assert.equal(existsSync(path.join(root, retired)), false, `Retired source root still exists: ${retired}`);
  }
  const pkg = JSON.parse(read('package.json'));
  for (const workspace of pkg.workspaces) {
    const platform = JSON.parse(read(`${workspace}/package.json`));
    assert.ok(platform.private);
    assert.ok(platform.scripts.build, `${workspace} needs its own build entry or explicit unimplemented boundary`);
  }
  assert.ok(read('vite.config.ts').includes('./apps/web-mobile/vite.config'));
  assert.ok(read('tools/supabase.mjs').includes('--workdir'));
});

test('vendor boundaries remain explicit and cannot claim an empty app is built', () => {
  const matrix = JSON.parse(read('contracts/feature-specs/platform-matrix.json'));
  for (const id of ['huawei-harmonyos', 'xiaomi-hyperos']) {
    const state = matrix.platforms.find(p => p.id === id);
    assert.equal(state.status, 'not-independently-implemented');
    assert.equal(state.currentPath, null);
    assert.ok(read(`apps/${id}/package.json`).includes('--build'));
  }
  assert.ok(read('tools/platform-doctor.mjs').includes('process.exitCode = 2'));
});
