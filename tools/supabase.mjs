import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
if (args.some((arg) => arg === "--workdir" || arg.startsWith("--workdir="))) {
  throw new Error("Use the repository backend workspace; --workdir cannot be overridden.");
}
const result = spawnSync(process.execPath, [
  resolve(root, "node_modules/supabase/dist/supabase.js"),
  ...args,
  "--workdir", resolve(root, "backend"),
], { cwd: root, env: process.env, stdio: "inherit", windowsHide: true });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
