from __future__ import annotations

import json
import math
import os
import sys
import tempfile
from pathlib import Path

import av
from PIL import Image, ImageOps

from .config import ExportSettings
from .media import run_ffmpeg
from .planner import estimate_size


def validate_plan(plan: dict) -> ExportSettings:
    settings = ExportSettings.model_validate(plan["export"])
    if plan.get("schema_version") != 1 or not plan.get("timeline") or not isinstance(plan.get("music"), list):
        raise ValueError("Unsupported or empty plan")
    media = {m["id"]: m for m in plan["media"]}
    cursor = 0.0
    from .config import Transition
    for slot in plan["timeline"]:
        for key in ("start", "end", "duration", "source_start"):
            if not isinstance(slot[key], (int, float)) or not math.isfinite(slot[key]):
                raise ValueError(f"Invalid slot {key}")
        if abs(slot["start"] - cursor) > 1e-5 or slot["duration"] <= 0 or abs(slot["end"] - slot["start"] - slot["duration"]) > 1e-5:
            raise ValueError("Timeline must be contiguous with positive durations")
        if abs(slot["duration"] * settings.fps - round(slot["duration"] * settings.fps)) > 1e-4:
            raise ValueError("Timeline duration must align with export frame rate; regenerate plan after changing FPS")
        if slot["media_id"] not in media:
            raise ValueError("Timeline references unknown media")
        medium = media[slot["media_id"]]
        if slot["source_start"] < medium["source_start"] or (medium["source_end"] is not None and slot["source_start"] >= medium["source_end"]):
            raise ValueError("Timeline references an out-of-range source position")
        Transition.model_validate(slot["transition"])
        cursor = slot["end"]
    if abs(cursor - plan["duration"]) > 1e-5:
        raise ValueError("Timeline and project duration disagree")
    for item in [*plan["media"], *plan["music"]]:
        if item.get("kind") == "color":
            continue
        if not Path(item["path"]).is_file():
            raise ValueError(f"Missing source: {item['path']}")
    return settings


def transition_frames(plan: dict, fps: int) -> list[int]:
    slots = plan["timeline"]
    result = []
    for i, slot in enumerate(slots):
        transition = slot["transition"]
        if i == len(slots) - 1 or transition["name"] == "cut":
            result.append(0)
        else:
            # Cap overlap to avoid consuming neighboring short slots.
            allowed = min(transition["duration"], slot["duration"] / 2, slots[i + 1]["duration"] / 2)
            result.append(max(0, math.floor(allowed * fps + 1e-6)))
    return result


def fill_video_gaps(plan: dict) -> dict:
    """Independent tracks render uncovered video as black, without moving edits."""
    filled, cursor = [], 0.0
    black_id = "__frameflow_gap"
    while any(m["id"] == black_id for m in plan["media"]):
        black_id += "_"
    def gap(end):
        filled.append({"start": cursor, "end": end, "duration": end-cursor, "source_start": 0,
                       "media_id": black_id, "transition": {"name": "cut", "duration": 0}})
    for slot in plan["timeline"]:
        if slot["start"] < cursor - 1e-5:
            raise ValueError("Video clips overlap")
        if slot["start"] > cursor + 1e-5:
            gap(slot["start"])
        filled.append(slot)
        cursor = slot["end"]
    if plan["duration"] > cursor + 1e-5:
        gap(plan["duration"])
    media = [*plan["media"], {"id": black_id, "kind": "color", "path": "", "source_start": 0, "source_end": None}]
    return {**plan, "timeline": filled, "media": media}


def render(plan: dict, destination: Path, overwrite: bool = False) -> dict:
    plan = fill_video_gaps(plan)
    settings = validate_plan(plan)
    destination = destination.resolve()
    if destination.suffix.lower() != "." + settings.container:
        raise ValueError(f"Output filename must end with .{settings.container}")
    if destination.exists() and not overwrite:
        raise ValueError(f"Output already exists (use --overwrite): {destination}")
    sources = {Path(m["path"]).resolve() for m in [*plan["media"], *plan["music"]] if m.get("path")}
    if destination in sources:
        raise ValueError("Output must not replace a project source file")
    destination.parent.mkdir(parents=True, exist_ok=True)
    fps, width, height = settings.fps, settings.width, settings.height
    media = {m["id"]: m for m in plan["media"]}
    transitions = transition_frames(plan, fps)
    with tempfile.TemporaryDirectory(prefix="mvbuild-", dir=destination.parent) as working:
        temp = Path(working)
        clips = []
        for index, slot in enumerate(plan["timeline"]):
            print(f"Rendering clip {index + 1}/{len(plan['timeline'])}", file=sys.stderr, flush=True)
            medium = media[slot["media_id"]]
            frames = round(slot["duration"] * fps) + transitions[index]
            clip_duration = frames / fps
            filters = []
            if medium["kind"] == "color":
                inputs = ["-f", "lavfi", "-i", f"color=c=black:s={width}x{height}:r={fps}"]
            elif medium["kind"] == "image":
                image_path = temp / f"still-{index}.png"
                with Image.open(medium["path"]) as source:
                    ImageOps.exif_transpose(source).convert("RGB").save(image_path)
                inputs = ["-loop", "1", "-framerate", str(fps), "-i", str(image_path)]
            else:
                inputs = ["-ss", str(slot["source_start"]), "-i", medium["path"]]
                available = medium["source_end"] - slot["source_start"]
                filters.extend([f"trim=duration={available:.9f}", "setpts=PTS-STARTPTS", f"fps={fps}"])
                if medium["kind"] == "gif":
                    # Loop the selected GIF range, preserving input frame timing through fps conversion.
                    loop_frames = max(1, round(available * fps))
                    filters.extend([f"loop=loop=-1:size={loop_frames}:start=0", f"setpts=N/{fps}/TB"])
                else:
                    filters.append(f"tpad=stop_mode=clone:stop_duration={clip_duration:.9f}")
            if settings.fit == "contain":
                filters.extend([f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2", f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black"])
            else:
                filters.extend([f"scale={width}:{height}:force_original_aspect_ratio=increase:force_divisible_by=2", f"crop={width}:{height}"])
            filters.extend([f"fps={fps}", "setsar=1", "format=yuv420p", "settb=AVTB", "setpts=PTS-STARTPTS"])
            clip = temp / f"clip-{index}.mkv"
            run_ffmpeg(["-y", *inputs, "-an", "-vf", ",".join(filters), "-frames:v", str(frames), "-c:v", "ffv1", "-threads", "2", str(clip)])
            clips.append(clip)
        # Build audio independently, with explicit sample rates and channel layouts.
        audio_inputs, audio_filters = [], []
        audio_cursor = 0.0
        for index, track in enumerate(plan["music"]):
            offset = track.get("offset", audio_cursor)
            if not math.isfinite(offset) or offset < 0:
                raise ValueError("Invalid audio timeline position")
            audio_cursor = offset + track["duration"]
            delay_samples = round(offset * 48000)
            audio_inputs.extend(["-ss", str(track["source_start"]), "-t", str(track["duration"]), "-i", track["path"]])
            audio_filters.append(f"[{index}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,adelay={delay_samples}S:all=1[a{index}]")
        audio_path = temp / "music.wav"
        if plan["music"]:
            joined = "".join(f"[a{i}]" for i in range(len(plan["music"])))
            audio_filters.append(f"{joined}amix=inputs={len(plan['music'])}:duration=longest:dropout_transition=0:normalize=0,apad,atrim=duration={plan['duration']:.9f}[audio]")
            run_ffmpeg(["-y", *audio_inputs, "-filter_complex", ";".join(audio_filters), "-map", "[audio]", "-c:a", "pcm_s16le", str(audio_path)])
        else:
            run_ffmpeg(["-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", str(plan["duration"]), "-c:a", "pcm_s16le", str(audio_path)])
        inputs, graph = [], []
        for index, clip in enumerate(clips):
            inputs.extend(["-i", str(clip)])
            # FFmpeg 7 setpts can clear frame-rate metadata; fps must follow it.
            graph.append(f"[{index}:v]setpts=PTS-STARTPTS,fps={fps}:eof_action=pass,settb=AVTB[v{index}]")
        current = "v0"
        for index in range(1, len(clips)):
            previous = plan["timeline"][index - 1]
            count = transitions[index - 1]
            label = f"join{index}"
            if count:
                graph.append(f"[{current}][v{index}]xfade=transition={previous['transition']['name']}:duration={count / fps:.9f}:offset={previous['end']:.9f},fps={fps}:eof_action=pass,settb=AVTB[{label}]")
            else:
                graph.append(f"[{current}][v{index}]concat=n=2:v=1:a=0,fps={fps}:eof_action=pass,settb=AVTB[{label}]")
            current = label
        # Compensate for at most one EOF frame lost to filter timestamp rounding.
        # Larger truncation is still rejected by the encoded video span check.
        expected_frames = round(plan["duration"] * fps)
        graph.append(f"[{current}]tpad=stop_mode=clone:stop_duration={1 / fps:.9f},trim=end_frame={expected_frames}[final]")
        current = "final"
        inputs.extend(["-i", str(audio_path)])
        encoder = {"h264": "libx264", "hevc": "libx265", "vp9": "libvpx-vp9"}[settings.codec]
        output = temp / ("finished." + settings.container)
        encoding = ["-c:v", encoder, "-b:v", f"{settings.video_kbps}k", "-maxrate", f"{round(settings.video_kbps * 1.5)}k", "-bufsize", f"{settings.video_kbps * 2}k", "-pix_fmt", "yuv420p", "-threads", "4"]
        if settings.codec in {"h264", "hevc"}:
            encoding.extend(["-preset", "fast"])
        if settings.codec == "hevc":
            encoding.extend(["-tag:v", "hvc1", "-x265-params", "pools=4:frame-threads=2"])
        if settings.codec == "vp9":
            encoding.extend(["-deadline", "good", "-cpu-used", "4"])
        if settings.container == "mp4":
            encoding.extend(["-movflags", "+faststart"])
        encoding.extend(["-c:a", "libopus" if settings.container == "webm" else "aac", "-b:a", f"{settings.audio_kbps}k"])
        print("Compositing transitions and encoding final video", file=sys.stderr, flush=True)
        run_ffmpeg(["-y", "-filter_complex_threads", "2", *inputs, "-filter_complex", ";".join(graph), "-map", f"[{current}]", "-map", f"{len(clips)}:a:0", *encoding,
                    "-t", f"{plan['duration']:.9f}", "-r", str(fps), str(output)])
        # Container duration can be extended by audio and hide truncated video.
        with av.open(str(output)) as encoded:
            spans = [(float(packet.pts * packet.time_base), max(float(packet.duration * packet.time_base), 1 / fps))
                     for packet in encoded.demux(video=0) if packet.pts is not None]
        if not spans:
            raise RuntimeError("Encoder produced no video packets")
        actual_duration = max(start + length for start, length in spans) - min(start for start, _ in spans)
        if abs(actual_duration - plan["duration"]) > 0.5 / fps + 0.002:
            raise RuntimeError(f"Rendered duration mismatch: {actual_duration:.3f}s vs {plan['duration']:.3f}s")
        if destination.exists() and not overwrite:
            raise ValueError(f"Output appeared during rendering: {destination}")
        os.replace(output, destination)
    return {"path": str(destination), "duration": actual_duration, "actual_bytes": destination.stat().st_size,
            "actual_mib": round(destination.stat().st_size / 1024 ** 2, 2),
            "size_estimate": estimate_size(plan["duration"], settings.video_kbps, settings.audio_kbps),
            "effective_transition_frames": transitions}


def load_plan(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8-sig"))
