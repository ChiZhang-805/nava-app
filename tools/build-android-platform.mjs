import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const [platform = 'android-native', task = 'assembleDebug'] = process.argv.slice(2);
const folders = { 'android-native': 'apps/android/native', xiaomi: 'apps/xiaomi', android: 'apps/android' };
if (!folders[platform] || !['assembleDebug', 'testDebugUnitTest', 'connectedDebugAndroidTest', 'lintDebug', 'test'].includes(task)) throw Error('Unsupported platform or Gradle task');
const cwd = path.join(root, folders[platform]);
const env = { ...process.env };
const navaIndex = root.toLowerCase().indexOf(`${path.sep}nava-app${path.sep}`);
const cache = navaIndex >= 0 ? path.join(root.slice(0, navaIndex), 'NAVA-App', 'Caches', 'Gradle') : path.join(cwd, '.gradle-cache');
env.GRADLE_USER_HOME ||= cache;
mkdirSync(env.GRADLE_USER_HOME, { recursive: true });
const java = env.JAVA_HOME ? path.join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
const javaResult = spawnSync(java, ['-version'], { env, windowsHide: true, encoding: 'utf8' });
if (javaResult.status !== 0) {
  console.error('JDK 17 is required. Set JAVA_HOME for this process; no global environment was modified.');
  process.exit(2);
}
if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && !existsSync(path.join(cwd, 'local.properties'))) {
  console.error('Android SDK 35 is required. Configure ANDROID_HOME or this platform local.properties, then rerun this command.');
  process.exit(2);
}
// Each native target owns its wrapper; generic Capacitor retains its existing wrapper.
const wrapper = path.join(cwd, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const args = [task, '--no-daemon', '--console=plain'];
const result = process.platform === 'win32'
  ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${wrapper}" ${args.join(' ')}"`], { cwd, env, stdio: 'inherit', windowsHide: true })
  : spawnSync('sh', [wrapper, ...args], { cwd, env, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
