from __future__ import annotations

import math
from collections import Counter

from .config import Project


def estimate_size(duration: float, video_kbps: int, audio_kbps: int) -> dict:
    payload = duration * (video_kbps + audio_kbps) * 1000 / 8
    return {"target_bytes": round(payload * 1.02), "estimated_mib": round(payload * 1.02 / 1024 ** 2, 2),
            "rough_range_mib": [round(payload * 0.75 / 1024 ** 2, 2), round(payload * 1.25 / 1024 ** 2, 2)],
            "note": "Target bitrate estimate including 2% overhead; actual variable bitrate output can fall outside the rough range."}


def compatibility(slot: dict, medium: dict, aspect: float, theme: str) -> float:
    energy_match = 1 - abs(slot["energy"] - medium["motion"])
    # Global exposure and saturation are weak style hints, never emotion labels.
    appearance = 1 - abs(slot["energy"] - (medium["brightness"] + medium["saturation"]) / 2)
    aspect_match = math.exp(-abs(math.log((medium["width"] / medium["height"]) / aspect)))
    duration_match = 1.0 if medium["duration"] is None else min(1, medium["duration"] / slot["duration"])
    tag_match = float(bool(theme.strip()) and any(tag.casefold() in theme.casefold() for tag in medium["tags"] if tag))
    return 0.45 * energy_match + 0.1 * appearance + 0.15 * aspect_match + 0.2 * duration_match + 0.1 * tag_match


def arrange(project: Project, slots: list[dict], media: list[dict], suggestions: dict[int, dict] | None = None) -> list[dict]:
    suggestions = suggestions or {}
    by_id = {m["id"]: m for m in media}
    overrides = {o.slot: o for o in project.overrides}
    if any(index >= len(slots) for index in overrides):
        raise ValueError(f"Override slot is outside generated timeline (0..{len(slots) - 1})")
    for override in project.overrides:
        medium = by_id[override.media_id]
        if (medium["duration"] is None and override.source_start != 0) or (medium["duration"] is not None and override.source_start >= medium["duration"]):
            raise ValueError(f"Override source_start is outside selected media: {override.media_id}")
    # Beam search incorporates repetition costs across candidate sequences.
    beams = [(0.0, [], Counter())]
    aspect = project.export.width / project.export.height
    for slot in slots:
        locked = overrides.get(slot["index"])
        candidates = [by_id[locked.media_id]] if locked else media
        expanded = []
        for total, sequence, counts in beams:
            for medium in candidates:
                score = compatibility(slot, medium, aspect, project.theme)
                score -= 0.14 * counts[medium["id"]]
                if sequence and sequence[-1][0] == medium["id"]:
                    score -= 0.45
                suggestion = suggestions.get(slot["index"])
                if suggestion and suggestion["media_id"] == medium["id"]:
                    score += 0.5
                updated = counts.copy()
                updated[medium["id"]] += 1
                expanded.append((total + score, sequence + [(medium["id"], score)], updated))
        beams = sorted(expanded, key=lambda candidate: candidate[0], reverse=True)[:16]
    result = []
    for slot, (media_id, score) in zip(slots, beams[0][1]):
        medium = by_id[media_id]
        override = overrides.get(slot["index"])
        transition = override.transition if override and override.transition else project.transition
        suggestion = suggestions.get(slot["index"])
        source_offset = override.source_start if override else 0.0
        result.append({**slot, "media_id": media_id, "source_start": medium["source_start"] + source_offset,
                       "score": round(score, 4), "locked": override is not None,
                       "reason": "Manual assignment" if override else (suggestion["reason"] if suggestion and suggestion["media_id"] == media_id else "Local energy / visual change / aspect / duration / variety scoring"),
                       "transition": transition.model_dump()})
    return result
