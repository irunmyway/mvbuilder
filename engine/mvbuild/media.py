from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import av
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageOps

from .config import Media


def ffmpeg() -> str:
    return imageio_ffmpeg.get_ffmpeg_exe()


def run_ffmpeg(args: list[str]) -> bytes:
    result = subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-nostdin", *args], capture_output=True,
                            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0)
    if result.returncode:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace")[-5000:])
    return result.stdout


def duration_of(path: str, kind: str) -> float:
    with av.open(path) as container:
        streams = container.streams.audio if kind == "audio" else container.streams.video
        if not streams:
            raise ValueError(f"No {kind} stream in {path}")
        stream = streams[0]
        if stream.duration is not None and stream.time_base is not None:
            duration = float(stream.duration * stream.time_base)
        elif container.duration is not None:
            duration = container.duration / av.time_base
        else:
            # Some GIF containers omit duration; sum frame metadata without decoding pixels.
            if Path(path).suffix.lower() == ".gif":
                with Image.open(path) as gif:
                    duration = 0.0
                    for index in range(gif.n_frames):
                        gif.seek(index)
                        duration += max(10, gif.info.get("duration", 100)) / 1000
            else:
                raise ValueError(f"Cannot determine duration: {path}")
        if duration <= 0:
            raise ValueError(f"Empty media: {path}")
        return duration


def bounds(item, duration: float) -> tuple[float, float]:
    end = duration if item.end is None else item.end
    if item.start >= duration or end > duration + 0.05:
        raise ValueError(f"Selected range exceeds source duration ({duration:.3f}s): {item.path}")
    return item.start, min(end, duration)


def sample_frame(path: str, at: float) -> Image.Image:
    raw = run_ffmpeg(["-ss", str(at), "-i", path, "-frames:v", "1", "-vf", "scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"])
    if len(raw) != 160 * 90 * 3:
        raise ValueError(f"Unable to decode frame at {at:.3f}s: {path}")
    return Image.frombytes("RGB", (160, 90), raw)


def analyze_media(item: Media, thumbnail_dir: Path) -> dict:
    path = Path(item.path)
    still = False
    try:
        with Image.open(path) as source:
            still = not getattr(source, "is_animated", False)
            if still:
                width, height = ImageOps.exif_transpose(source).size
                frames = [ImageOps.fit(ImageOps.exif_transpose(source).convert("RGB"), (160, 90))]
    except (OSError, ValueError):
        pass
    if still:
        if item.start or item.end is not None:
            raise ValueError(f"A still image does not accept source start/end: {path}")
        kind, duration, start, end = "image", None, 0.0, None
    else:
        kind = "gif" if path.suffix.lower() == ".gif" else "video"
        duration = duration_of(str(path), "video")
        start, end = bounds(item, duration)
        with av.open(str(path)) as container:
            stream = container.streams.video[0]
            width, height = stream.width, stream.height
        # Sparse samples measure visual change, not physical object velocity.
        points = np.linspace(start, max(start, end - min(0.15, (end - start) / 3)), min(8, max(2, int(end - start) + 1)))
        frames = [sample_frame(str(path), float(t)) for t in points]
    arrays = np.stack([np.asarray(f, dtype=np.float32) / 255 for f in frames])
    brightness = float(np.mean(arrays @ np.array([0.2126, 0.7152, 0.0722])))
    saturation = float(np.mean(arrays.max(axis=-1) - arrays.min(axis=-1)))
    motion = 0.0 if len(frames) < 2 else float(np.clip(np.mean(np.abs(np.diff(arrays, axis=0))) * 3, 0, 1))
    thumbnail_dir.mkdir(parents=True, exist_ok=True)
    thumbnail = thumbnail_dir / f"{item.id}.jpg"
    sheet = Image.new("RGB", (160 * min(4, len(frames)), 90))
    for index, frame in enumerate(frames[:4]):
        sheet.paste(frame, (index * 160, 0))
    sheet.save(thumbnail, quality=85)
    return {
        "id": item.id, "path": item.path, "kind": kind, "width": width, "height": height,
        "source_start": start, "source_end": end, "duration": None if still else end - start,
        "brightness": round(brightness, 4), "saturation": round(saturation, 4),
        "motion": round(motion, 4), "tags": item.tags, "thumbnail": str(thumbnail.resolve()),
    }
