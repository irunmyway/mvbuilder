"""One-job JSON-lines worker shared by the Tauri app and packaged sidecar."""
from __future__ import annotations

import copy
import hashlib
import json
import os
import sys
from pathlib import Path


def emit(stage: str, message: str = "", **data):
    sys.__stdout__.write(json.dumps({"stage": stage, "message": message, **data}, ensure_ascii=False, allow_nan=False) + "\n")
    sys.__stdout__.flush()


class ProgressStream:
    def __init__(self):
        self.buffer = ""

    def write(self, text):
        self.buffer += text
        while "\n" in self.buffer:
            line, self.buffer = self.buffer.split("\n", 1)
            if line.strip():
                emit("working", line.strip())
        return len(text)

    def flush(self):
        pass


def probe(path: str, cache: Path) -> dict:
    import numpy as np
    from .config import Media
    from .media import analyze_media, duration_of, run_ffmpeg
    import av

    source = Path(path).resolve()
    if not source.is_file():
        raise ValueError(f"文件不存在：{source}")
    identity = hashlib.sha256(f"{source}:{source.stat().st_mtime_ns}".encode()).hexdigest()[:16]
    # Audio with album cover art is still treated as audio by its extension.
    audio_extensions = {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".aiff", ".wma"}
    if source.suffix.lower() in audio_extensions:
        duration = duration_of(str(source), "audio")
        raw = run_ffmpeg(["-i", str(source), "-vn", "-ac", "1", "-ar", "4000", "-f", "f32le", "pipe:1"])
        samples = np.frombuffer(raw, dtype="<f4")
        peaks = [float(np.max(np.abs(chunk))) if len(chunk) else 0.0 for chunk in np.array_split(samples, min(700, max(1, len(samples))))]
        preview = cache / f"{identity}.mp3"
        run_ffmpeg(["-y", "-i", str(source), "-vn", "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", str(preview)])
        return {"path": str(source), "kind": "audio", "duration": duration, "width": 0, "height": 0, "waveform": peaks, "preview": str(preview)}
    analyzed = analyze_media(Media(id=identity, path=str(source)), cache)
    return {"path": str(source), "kind": analyzed["kind"], "duration": analyzed["duration"], "width": analyzed["width"], "height": analyzed["height"], "thumbnail": analyzed["thumbnail"]}


def execute(request: dict, directory: Path):
    directory.mkdir(parents=True, exist_ok=True)
    kind = request["kind"]
    if kind == "probe":
        paths = request.get("paths", [])
        result, errors = [], []
        for i, path in enumerate(paths):
            emit("working", f"读取素材 {i + 1}/{len(paths)}", progress=i / max(1, len(paths)))
            try:
                result.append(probe(path, directory))
            except Exception as exc:
                errors.append({"path": path, "error": str(exc)})
        return {"assets": result, "errors": errors}
    if kind == "demo":
        from .demo import create_demo
        from .config import load_project
        from .pipeline import analyze
        project = load_project(create_demo(directory / "sources"))
        project.export.width, project.export.height = 720, 1280
        assets = [probe(item.path, directory) for item in [*project.music[:1], *project.media]]
        return {"project": project.model_dump(), "plan": analyze(project, directory / "plan.json"), "assets": assets}
    if kind == "analyze":
        from .config import load_project, save_json
        from .pipeline import analyze
        config = directory / "project.json"
        save_json(config, request["project"])
        project = load_project(config)
        return {"plan": analyze(project, directory / "plan.json")}
    if kind == "render":
        from .render import render
        plan = copy.deepcopy(request["plan"])
        if request.get("preview"):
            settings = plan["export"]
            scale = min(1, 640 / max(settings["width"], settings["height"]))
            settings.update(width=max(64, round(settings["width"] * scale / 2) * 2), height=max(64, round(settings["height"] * scale / 2) * 2), container="mp4", codec="h264", video_kbps=1200, audio_kbps=128)
            output = directory / "preview.mp4"
        else:
            output = Path(request["output"]).resolve()
        # A desktop save dialog confirms replacement of an existing output.
        return render(plan, output, overwrite=True)
    raise ValueError(f"未知任务：{kind}")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    sys.stderr = ProgressStream()
    try:
        request = json.loads(sys.stdin.readline())
        result = execute(request, Path(request.pop("work_dir")).resolve())
        emit("complete", "已完成", progress=1, result=result)
        return 0
    except Exception as exc:
        emit("error", str(exc), error=f"{type(exc).__name__}: {exc}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
