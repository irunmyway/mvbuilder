from __future__ import annotations

import librosa
import numpy as np

from .config import BeatSettings, Track
from .media import bounds, duration_of, run_ffmpeg

SR = 22050
HOP = 256


def analyze_track(track: Track, offset: float) -> dict:
    start, end = bounds(track, duration_of(track.path, "audio"))
    raw = run_ffmpeg(["-ss", str(start), "-i", track.path, "-t", str(end - start), "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"])
    y = np.frombuffer(raw, dtype="<f4").copy()
    if y.size < SR // 10 or not np.isfinite(y).all():
        raise ValueError(f"Audio selection is empty, too short or invalid: {track.path}")
    duration = len(y) / SR
    rms = librosa.feature.rms(y=y, hop_length=HOP)[0]
    onset = librosa.onset.onset_strength(y=y, sr=SR, hop_length=HOP)
    tempo, frames = librosa.beat.beat_track(onset_envelope=onset, sr=SR, hop_length=HOP, trim=False)
    times = librosa.frames_to_time(frames, sr=SR, hop_length=HOP)
    times = times[(times > 0) & (times < duration)]
    silent = float(np.sqrt(np.mean(y ** 2))) < 1e-5
    regularity = 0.0
    if len(times) >= 4 and not silent and np.max(onset) > 1e-5:
        intervals = np.diff(times)
        regularity = float(np.clip(1 - np.std(intervals) / max(np.mean(intervals), 1e-6), 0, 1))
        peak_strength = float(np.mean(onset[np.clip(frames, 0, len(onset) - 1)]) / max(np.percentile(onset, 95), 1e-6))
        regularity *= float(np.clip(peak_strength, 0, 1))
    if silent:
        times = np.array([])
    # RMS is mapped logarithmically; retain level differences between songs.
    levels = np.clip((20 * np.log10(np.maximum(rms, 1e-6)) + 50) / 45, 0, 1)
    energy = [{"time": round(offset + i * HOP / SR, 6), "value": round(float(levels[i]), 4)} for i in range(0, len(levels), 8)]
    return {
        "id": track.id, "path": track.path, "source_start": start, "source_end": start + duration,
        "offset": offset, "duration": duration,
        "bpm": None if silent or not len(times) else round(float(np.asarray(tempo).reshape(-1)[0]), 2),
        "beat_confidence": round(regularity, 3), "confidence_kind": "uncalibrated_heuristic",
        "beats": [round(offset + float(t), 6) for t in times], "energy": energy,
        "warning": "Silence: no rhythmic beats detected" if silent else ("Weak rhythmic evidence; review beat markers" if regularity < 0.45 else None),
    }


def make_slots(tracks: list[dict], settings: BeatSettings, fps: int) -> list[dict]:
    duration = max((t["offset"] + t["duration"] for t in tracks), default=0)
    total_frames = round(duration * fps)
    if total_frames < 1:
        raise ValueError("Timeline is shorter than one frame")
    if any(t >= duration for t in settings.manual_markers):
        raise ValueError("Manual marker must fall strictly inside the music timeline")
    mandatory = {0, total_frames}
    mandatory.update(round(t["offset"] * fps) for t in tracks)
    mandatory.update(round((t["offset"] + t["duration"]) * fps) for t in tracks)
    if settings.mode in {"manual", "merge"}:
        manual_frames = [round(t * fps) for t in settings.manual_markers]
        if len(manual_frames) != len(set(manual_frames)):
            raise ValueError("Manual markers collide after frame quantization")
        if any(f <= 0 or f >= total_frames for f in manual_frames):
            raise ValueError("Manual marker rounds outside the interior of the timeline")
        mandatory.update(manual_frames)
    candidates = set()
    if settings.mode != "manual":
        for track in tracks:
            if track["beat_confidence"] >= 0.45:
                candidates.update(round(t * fps) for t in track["beats"][::settings.beats_per_cut])
    cuts = sorted(mandatory)
    if settings.mode != "manual":
        min_frames = max(1, round(settings.min_cut * fps))
        max_frames = max(min_frames, round(settings.max_cut * fps))
        expanded = [cuts[0]]
        for left, right in zip(cuts, cuts[1:]):
            cursor = left
            while right - cursor > max_frames:
                possible = [c for c in candidates if cursor + min_frames <= c <= cursor + max_frames and c <= right - min_frames]
                nxt = min(possible) if possible else min(cursor + max_frames, right - min_frames)
                if nxt <= cursor:
                    break
                expanded.append(nxt)
                cursor = nxt
            # Preserve beat-based edits even when the remaining interval is short.
            possible = sorted(c for c in candidates if cursor + min_frames <= c <= right - min_frames)
            for candidate in possible:
                if candidate - cursor >= min_frames:
                    expanded.append(candidate)
                    cursor = candidate
            expanded.append(right)
        cuts = sorted(set(expanded))
    excluded = {round(t * fps) for t in settings.excluded_markers}
    cuts = [cut for cut in cuts if cut in {0, total_frames} or cut not in excluded]
    energy = [e for track in tracks for e in track["energy"]]
    slots = []
    for index, (left, right) in enumerate(zip(cuts, cuts[1:])):
        if right <= left:
            continue
        start, end = left / fps, right / fps
        values = [e["value"] for e in energy if start <= e["time"] < end]
        slots.append({"index": index, "start": start, "end": end, "duration": end - start,
                      "energy": round(float(np.mean(values)) if values else 0, 4),
                      "boundary": "manual_or_track" if left in mandatory else "automatic"})
    return slots
