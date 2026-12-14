import { spawnSync } from "node:child_process";
import { developmentEnvironment } from "./toolchain.mjs";

const result = spawnSync("cargo", process.argv.slice(2), {
  stdio: "inherit",
  env: developmentEnvironment(),
});
if (result.error) console.error(result.error);
process.exit(result.status ?? 1);
