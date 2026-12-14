import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { repositoryRoot, developmentEnvironment } from "./toolchain.mjs";
const local = join(repositoryRoot, ".dev", "python", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const result = spawnSync(process.env.MVBUILD_PYTHON ?? (existsSync(local) ? local : "python"), process.argv.slice(2), {
  cwd: join(repositoryRoot, "engine"), stdio:"inherit", windowsHide:true,
  env:{...developmentEnvironment(), PYTHONPYCACHEPREFIX:join(repositoryRoot,".tmp","python-cache")}
});
if(result.error)console.error(result.error);
process.exit(result.status??1);
