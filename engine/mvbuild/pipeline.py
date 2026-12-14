from __future__ import annotations

import sys
from pathlib import Path

from .ai import suggest
from .audio import analyze_track, make_slots
from .config import Project, save_json
from .media import analyze_media
from .planner import arrange, estimate_size


def analyze(project: Project, output: Path) -> dict:
    tracks, offset = [], 0.0
    for index, track in enumerate(project.music):
        print(f"Analyzing music {index + 1}/{len(project.music)}", file=sys.stderr, flush=True)
        start = track.offset if track.offset is not None else offset
        result = analyze_track(track, start)
        tracks.append(result)
        offset = max(offset, start + result["duration"])
    media = []
    for index, item in enumerate(project.media):
        print(f"Analyzing media {index + 1}/{len(project.media)}: {item.id}", file=sys.stderr, flush=True)
        media.append(analyze_media(item, output.parent / (output.stem + "-thumbnails")))
    slots = make_slots(tracks, project.beats, project.export.fps)
    excluded = {round(t * project.export.fps) for t in project.beats.excluded_markers}
    for track in tracks:
        track["beats"] = [t for t in track["beats"] if round(t * project.export.fps) not in excluded]
    suggestions, ai_status = {}, {"enabled": project.ai.enabled, "status": "disabled"}
    if project.ai.enabled:
        print("Requesting optional local vision AI", file=sys.stderr, flush=True)
        try:
            suggestions = suggest(project.ai, slots, media, {o.slot for o in project.overrides}, project.theme)
            ai_status.update(status="ok", suggestions=len(suggestions), model=project.ai.model)
        except Exception as exc:
            ai_status.update(status="fallback", error=f"{type(exc).__name__}: {exc}")
            print(f"AI unavailable; using local rules: {exc}", file=sys.stderr, flush=True)
    timeline = arrange(project, slots, media, suggestions)
    result = {"schema_version": 1, "duration": slots[-1]["end"], "audio_duration": offset,
              "timebase": {"unit": "seconds", "fps": project.export.fps, "quantized_to_frames": True},
              "music": tracks, "media": media, "timeline": timeline, "ai": ai_status,
              "export": project.export.model_dump(),
              "size_estimate": estimate_size(slots[-1]["end"], project.export.video_kbps, project.export.audio_kbps),
              "warnings": [t["warning"] for t in tracks if t["warning"]],
              "limitations": ["No downbeat/chorus/lyric recognition", "Sparse visual change is not optical flow", "Short video excerpts freeze on their final frame", "AI suggestions never change music timing or manual assignments"]}
    save_json(output, result)
    return result
