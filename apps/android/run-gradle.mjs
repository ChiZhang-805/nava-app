import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const task = process.argv[2];
if (!task) {
  throw new Error("A Gradle task is required.");
}

const projectDirectory = fileURLToPath(new URL(".", import.meta.url));
const wrapper = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
const result = spawnSync(wrapper, [task], {
  cwd: projectDirectory,
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 1);
