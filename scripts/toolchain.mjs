import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

export function developmentEnvironment() {
  const env = {
    ...process.env,
    CARGO_TARGET_DIR: join(repositoryRoot, ".tmp", "rust-target"),
    PATH: [join(homedir(), ".cargo", "bin"), process.env.PATH].join(delimiter),
  };
  const portable = join(repositoryRoot, ".dev", "toolchains", "msvc");
  const vcRoot = join(portable, "VC", "Tools", "MSVC");
  if (
    process.platform === "win32" &&
    existsSync(vcRoot) &&
    !process.env.MVBUILD_SYSTEM_TOOLCHAIN
  ) {
    const version = readdirSync(vcRoot)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .at(-1);
    const vc = join(vcRoot, version);
    const sdkBin = join(portable, "bin", "10.0.26100.0", "x64");
    const headers = join(
      portable,
      "sdk-headers",
      "c",
      "Include",
      "10.0.26100.0",
    );
    env.PATH = [join(vc, "bin", "Hostx64", "x64"), sdkBin, env.PATH].join(
      delimiter,
    );
    env.LIB = [
      join(vc, "lib", "x64"),
      join(portable, "sdk", "c", "um", "x64"),
      join(portable, "sdk", "c", "ucrt", "x64"),
      process.env.LIB ?? "",
    ].join(";");
    env.INCLUDE = [
      join(vc, "include"),
      ...["ucrt", "shared", "um", "winrt", "cppwinrt"].map((part) =>
        join(headers, part),
      ),
      process.env.INCLUDE ?? "",
    ].join(";");
    env.RC = join(sdkBin, "rc.exe");
    env.RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-msvc";
  }
  return env;
}
