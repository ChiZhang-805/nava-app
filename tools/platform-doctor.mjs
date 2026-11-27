import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const requested = process.argv.find(a => a.startsWith('--platform='))?.split('=')[1];
const build = process.argv.includes('--build');
const has = command => spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [command], { stdio: 'ignore', windowsHide: true }).status === 0;
const binary = name => process.platform === 'win32' ? `${name}.exe` : name;
const javaAvailable = has('java') || Boolean(process.env.JAVA_HOME && existsSync(path.join(process.env.JAVA_HOME, 'bin', binary('java'))));
const androidHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const hasAndroidPlatforms = Boolean(androidHome && existsSync(path.join(androidHome, 'platforms')) && readdirSync(path.join(androidHome, 'platforms')).some(name => /^android-\d+$/.test(name)));
const xcodeAvailable = process.platform === 'darwin' && has('xcodebuild');
const androidMissing = [...(!javaAvailable ? ['JDK (JAVA_HOME or java on PATH)'] : []), ...(!hasAndroidPlatforms ? ['Android SDK with an installed platform (ANDROID_HOME)'] : [])];
const harmonySdk = process.env.DEVECO_SDK_HOME;
const harmonyAvailable = Boolean(harmonySdk && existsSync(harmonySdk));
const hvigorAvailable = has('hvigorw') || has('hvigor') || Boolean(process.env.HVIGOR_PATH && existsSync(process.env.HVIGOR_PATH));
const platforms = [
  { id: 'web-mobile', entry: 'apps/web-mobile/package.json', nextCommand: 'npm run build', missing: has('node') ? [] : ['Node.js'] },
  { id: 'ios', entry: 'apps/ios/App/App.xcodeproj/project.pbxproj', nextCommand: 'npm run ios:build', missing: xcodeAvailable ? [] : ['macOS with Xcode'], limitation: 'WKWebView primary; SwiftUI opt-in remains partial' },
  { id: 'watchos', entry: 'apps/watchos/NavaWatchApp.swift', nextCommand: 'npm run watchos:build', missing: xcodeAvailable ? [] : ['macOS with Xcode and watchOS SDK'], limitation: 'Companion target owned by apps/ios/App/App.xcodeproj' },
  { id: 'android', entry: 'apps/android/build.gradle', nextCommand: 'npm run android:build', nativeCandidateCommand: 'npm run android:native:build', missing: androidMissing, limitation: 'Existing Capacitor product plus separate opt-in Compose candidate; not native feature parity' },
  { id: 'huawei', entry: 'apps/huawei/entry/src/main/ets/entryability/EntryAbility.ets', nextCommand: 'npm run huawei:build', missing: [...(!harmonyAvailable ? ['DevEco HarmonyOS SDK (DEVECO_SDK_HOME)'] : []), ...(!hvigorAvailable ? ['Hvigor from DevEco (HVIGOR_PATH or executable on PATH)'] : [])], limitation: 'ArkUI candidate; SDK compilation, signing and device visual acceptance are separate gates' },
  { id: 'xiaomi', entry: 'apps/xiaomi/app/build.gradle.kts', nextCommand: 'npm run xiaomi:build', missing: androidMissing, limitation: 'Independent Android/HyperOS Compose candidate; Xiaomi services and device acceptance are pending' },
];
const result = platforms.filter(p => !requested || p.id === requested).map(p => ({ ...p, entryExists: existsSync(path.join(root, p.entry)), sdkAvailable: p.missing.length === 0 }));
if (!result.length) throw Error(`Unknown platform: ${requested}`);
console.log(JSON.stringify({ platforms: result, nativeBuildsVerified: false }, null, 2));
if (build) {
  console.error('Doctor only diagnoses prerequisites; it never creates an app artifact. Run the reported nextCommand to compile the selected platform.');
  process.exitCode = 2;
}
