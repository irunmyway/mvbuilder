import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { developmentEnvironment, repositoryRoot } from "./toolchain.mjs";

const binary = join(
  repositoryRoot,
  "app",
  "node_modules",
  "@tauri-apps",
  "cli",
  "tauri.js",
);
const result = spawnSync(process.execPath, [binary, ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: join(repositoryRoot, "app"),
  env: developmentEnvironment(),
});
if (result.error) console.error(result.error);
process.exit(result.status ?? 1);
