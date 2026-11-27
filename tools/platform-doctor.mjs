import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const requested = process.argv.find(a => a.startsWith('--platform='))?.split('=')[1];
const build = process.argv.includes('--build');
const has = command => spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [command], { stdio: 'ignore', windowsHide: true }).status === 0;
const platforms = [
  { id: 'web-mobile', implemented: true, sdkAvailable: has('node'), entry: 'apps/web-mobile/package.json' },
  { id: 'ios', implemented: true, sdkAvailable: process.platform === 'darwin' && has('xcodebuild'), entry: 'apps/ios/App/App.xcodeproj/project.pbxproj', limitation: 'WKWebView primary; SwiftUI opt-in remains partial' },
  { id: 'watchos', implemented: true, sdkAvailable: process.platform === 'darwin' && has('xcodebuild'), entry: 'apps/watchos/NavaWatchApp.swift', limitation: 'Companion target owned by apps/ios/App/App.xcodeproj' },
  { id: 'android-generic', implemented: true, sdkAvailable: has('java') && Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT), entry: 'apps/android-generic/build.gradle' },
  { id: 'huawei-harmonyos', implemented: false, sdkAvailable: has('hvigorw') && Boolean(process.env.DEVECO_SDK_HOME), entry: 'apps/huawei-harmonyos/package.json', limitation: 'No ArkTS UIAbility or hvigor project exists yet; this boundary cannot produce a HAP' },
  { id: 'xiaomi-hyperos', implemented: false, sdkAvailable: has('java') && Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT), entry: 'apps/xiaomi-hyperos/package.json', limitation: 'No independent Xiaomi Android application exists yet; generic Android is not Xiaomi feature parity' },
];
const result = platforms.filter(p => !requested || p.id === requested).map(p => ({ ...p, entryExists: existsSync(path.join(root, p.entry)) }));
if (!result.length) throw Error(`Unknown platform: ${requested}`);
console.log(JSON.stringify({ platforms: result, nativeBuildsVerified: false }, null, 2));
if (build) {
  console.error('Build unavailable: implementation and required SDK must both exist. No placeholder artifact was generated.');
  process.exitCode = 2;
}
