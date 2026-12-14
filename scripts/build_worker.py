"""Build a native self-contained Python/FFmpeg worker on each target OS."""
import argparse
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--target", help="Rust host triple; default: rustc -vV host")
args = parser.parse_args()
target = args.target
if not target:
    version = subprocess.check_output(["rustc", "-vV"], text=True)
    target = next(line.split(": ", 1)[1] for line in version.splitlines() if line.startswith("host:"))
command = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile", "--name", "mvbuild-worker",
           "--distpath", str(root / ".tmp/worker-build/dist"), "--workpath", str(root / ".tmp/worker-build/build"), "--specpath", str(root / ".tmp/worker-build"),
           "--paths", str(root / "engine"), "--collect-all", "librosa", "--collect-all", "imageio_ffmpeg", "--collect-all", "av",
           "--collect-all", "soxr", "--hidden-import", "scipy.special._special_ufuncs", str(root / "scripts/worker_entry.py")]
if sys.platform == "win32":
    # Preserve pipe-based IPC while hiding any console owned by the bootloader.
    command[-1:-1] = ["--hide-console", "hide-early"]
subprocess.run(command, check=True, cwd=root)
suffix = ".exe" if sys.platform == "win32" else ""
destination = root / "app/src-tauri/binaries" / f"mvbuild-worker-{target}{suffix}"
destination.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(root / ".tmp/worker-build/dist" / f"mvbuild-worker{suffix}", destination)
print(destination)
