import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const toolchain = process.env.NAVA_JVM_TOOLCHAIN_DIR;
if (!toolchain) {
  console.error('Set NAVA_JVM_TOOLCHAIN_DIR to the project-local Kotlin compiler/JUnit jar directory, and JAVA_HOME to JDK 17. No automatic download is performed.');
  process.exit(2);
}
const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
const deps = ['kotlin-stdlib.jar', 'json.jar', 'junit.jar', 'hamcrest.jar', 'annotations.jar'].map(name => path.join(toolchain, name));
for (const file of [...deps, path.join(toolchain, 'kotlin-compiler.jar')]) if (!fs.existsSync(file)) throw Error(`Missing test dependency: ${path.basename(file)}`);
const navaIndex = root.toLowerCase().indexOf(`${path.sep}nava-app${path.sep}`);
const output = navaIndex >= 0 ? path.join(root.slice(0, navaIndex), 'NAVA-App', 'Build', 'TestRuns', 'native-jvm') : path.join(root, 'artifacts', 'native-jvm');
fs.mkdirSync(output, { recursive: true });
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const evidence = [];
for (const [platform, folder] of [['android', 'apps/android/native'], ['xiaomi', 'apps/xiaomi']]) {
  const sources = ['NavaApi.kt', 'JournalContract.kt', 'NavGeometry.kt', 'SessionOperation.kt'].map(file => path.join(root, folder, 'app/src/main/java/health/nava', platform, file));
  sources.push(...['NavaApiTest.kt', 'JournalContractTest.kt', 'SessionOperationTest.kt'].map(file => path.join(root, folder, 'app/src/test/java/health/nava', platform, file)));
  const jar = path.join(output, `${platform}-tests.jar`);
  const compile = spawnSync(java, ['-cp', path.join(toolchain, '*'), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib', '-no-reflect', '-jvm-target', '17', '-classpath', deps.join(path.delimiter), '-d', jar, ...sources], { encoding: 'utf8', windowsHide: true });
  fs.writeFileSync(path.join(output, `${platform}-compile.log`), `${compile.stdout || ''}${compile.stderr || ''}`);
  if (compile.error || compile.status !== 0) throw Error(`${platform} JVM compilation failed; inspect ${output}`);
  const test = spawnSync(java, ['-cp', [jar, ...deps].join(path.delimiter), 'org.junit.runner.JUnitCore', `health.nava.${platform}.JournalContractTest`, `health.nava.${platform}.NavaApiTest`, `health.nava.${platform}.SessionOperationTest`], { encoding: 'utf8', windowsHide: true });
  fs.writeFileSync(path.join(output, `${platform}-tests.log`), `${test.stdout || ''}${test.stderr || ''}`);
  console.log(`${platform}: ${test.stdout || test.stderr}`);
  if (test.error || test.status !== 0) throw Error(`${platform} JVM tests failed`);
  evidence.push({ platform, compileExit: compile.status, testExit: test.status, files: sources.map(file => ({ file: path.relative(root, file).replaceAll(path.sep, '/'), sha256: sha(file) })), composeCompiled: false, deviceTested: false });
}
fs.writeFileSync(path.join(output, 'evidence.json'), JSON.stringify(evidence, null, 2));
