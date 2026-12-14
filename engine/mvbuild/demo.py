from __future__ import annotations

import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from .config import save_json
from .media import run_ffmpeg


def create_demo(directory: Path) -> Path:
    directory = directory.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    names = ["pulse.wav", "calm.png", "motion.gif", "energy.mp4", "project.json"]
    if any((directory / name).exists() for name in names):
        raise ValueError("Demo directory contains generated filenames; choose a new directory")
    sr, duration = 22050, 12
    t = np.arange(sr * duration) / sr
    # Known 120 BPM ground truth plus a quiet harmonic bed.
    y = 0.035 * np.sin(2 * np.pi * 220 * t) + 0.025 * np.sin(2 * np.pi * 330 * t)
    for beat in np.arange(0.25, duration, 0.5):
        start = round(beat * sr)
        length = min(round(0.09 * sr), len(y) - start)
        local = np.arange(length) / sr
        y[start:start + length] += 0.7 * np.exp(-local * 65) * np.cos(2 * np.pi * 110 * local)
    with wave.open(str(directory / "pulse.wav"), "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(sr)
        audio.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())
    calm = Image.new("RGB", (640, 360), "#142d4e")
    draw = ImageDraw.Draw(calm)
    draw.ellipse((380, 50, 490, 160), fill="#f4bd70")
    draw.polygon([(0, 330), (190, 120), (420, 360)], fill="#295b6d")
    draw.polygon([(240, 360), (460, 175), (640, 320), (640, 360)], fill="#387b80")
    calm.save(directory / "calm.png")
    frames = []
    for index in range(20):
        frame = Image.new("RGB", (360, 640), "#29153d")
        canvas = ImageDraw.Draw(frame)
        x = 25 + round(210 * (0.5 + 0.5 * np.sin(index * np.pi / 10)))
        canvas.ellipse((x, 230, x + 90, 320), fill="#ee6c9a")
        canvas.rectangle((35, 440, 325, 457), fill="#6a5be0")
        frames.append(frame)
    frames[0].save(directory / "motion.gif", save_all=True, append_images=frames[1:], duration=80, loop=0)
    run_ffmpeg(["-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24", "-t", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(directory / "energy.mp4")])
    project = {
        "music": [{"path": "pulse.wav", "start": 0, "end": 8}, {"path": "pulse.wav", "start": 8, "end": 12}],
        "media": [{"id": "calm", "path": "calm.png", "tags": ["风景", "安静"]}, {"id": "motion", "path": "motion.gif", "tags": ["律动"]}, {"id": "energy", "path": "energy.mp4", "tags": ["运动"]}],
        "beats": {"beats_per_cut": 4, "min_cut": 1, "max_cut": 3, "mode": "merge", "manual_markers": [4]},
        "transition": {"name": "fade", "duration": 0.25},
        "overrides": [{"slot": 0, "media_id": "calm", "transition": {"name": "wipeleft", "duration": 0.25}}, {"slot": 1, "media_id": "motion"}, {"slot": 2, "media_id": "energy"}],
        "export": {"width": 360, "height": 640, "fps": 24, "container": "mp4", "codec": "h264", "video_kbps": 1000, "audio_kbps": 128, "fit": "contain"},
        "theme": "从安静风景进入运动节奏",
    }
    project_path = directory / "project.json"
    save_json(project_path, project)
    return project_path
