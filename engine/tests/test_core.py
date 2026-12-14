import copy
import wave
from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError

from mvbuild.ai import validate_suggestions
from mvbuild.audio import analyze_track, make_slots
from mvbuild.config import BeatSettings, ExportSettings, Project, Track, load_project
from mvbuild.demo import create_demo
from mvbuild.pipeline import analyze
from mvbuild.planner import arrange, estimate_size
from mvbuild.render import render, validate_plan


@pytest.fixture(scope="module")
def demo_path(tmp_path_factory):
    return create_demo(tmp_path_factory.mktemp("mv-demo"))


@pytest.fixture(scope="module")
def analyzed(demo_path, tmp_path_factory):
    project = load_project(demo_path)
    return project, analyze(project, tmp_path_factory.mktemp("analysis") / "plan.json")


def test_known_120_bpm_and_selected_ranges(analyzed):
    _, plan = analyzed
    first, second = plan["music"]
    assert first["duration"] == pytest.approx(8, abs=0.001)
    assert second["offset"] == pytest.approx(8, abs=0.001)
    assert second["source_start"] == 8
    assert first["bpm"] == pytest.approx(120, abs=4)
    truth = np.arange(0.25, 8, 0.5)
    detected = np.array(first["beats"])
    errors = np.min(abs(truth[:, None] - detected), axis=1)
    assert np.median(errors) < 0.08
    assert np.mean(errors < 0.1) >= 0.85


def test_mixed_media_manual_markers_and_locks(analyzed):
    _, plan = analyzed
    assert {m["kind"] for m in plan["media"]} == {"image", "gif", "video"}
    assert {4, 8}.issubset({s["start"] for s in plan["timeline"]})
    assert [s["media_id"] for s in plan["timeline"][:3]] == ["calm", "motion", "energy"]
    assert all(s["locked"] for s in plan["timeline"][:3])
    assert plan["duration"] == 12
    assert plan["ai"]["status"] == "disabled"


def test_manual_mode_does_not_add_auto_cuts(analyzed):
    _, plan = analyzed
    settings = BeatSettings(mode="manual", manual_markers=[1.01, 6.0], max_cut=2)
    slots = make_slots(plan["music"], settings, 24)
    assert [s["start"] for s in slots] == [0, 1, 6, 8]
    assert sum(s["duration"] for s in slots) == 12


def test_reject_markers_outside_range_or_same_frame(analyzed):
    _, plan = analyzed
    with pytest.raises(ValueError, match="inside"):
        make_slots(plan["music"], BeatSettings(mode="merge", manual_markers=[13]), 24)
    with pytest.raises(ValueError, match="collide"):
        make_slots(plan["music"], BeatSettings(mode="merge", manual_markers=[1.001, 1.002]), 24)


def test_silence_is_not_claimed_as_rhythm(tmp_path):
    path = tmp_path / "silence.wav"
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(22050)
        out.writeframes(bytes(22050 * 2 * 2))
    result = analyze_track(Track(path=str(path)), 0)
    assert result["bpm"] is None
    assert result["beats"] == []
    assert result["beat_confidence"] == 0
    assert "Silence" in result["warning"]


@pytest.mark.parametrize("data", [
    {"container": "webm", "codec": "h264"}, {"width": 361},
    {"fps": 0}, {"video_kbps": -1}, {"codec": "vp9", "container": "mp4"},
])
def test_invalid_export_options(data):
    with pytest.raises(ValidationError):
        ExportSettings(**data)


def test_ai_cannot_override_locks_or_invent_media(analyzed):
    _, plan = analyzed
    for assignments in [
        [{"slot": 0, "media_id": "calm", "reason": "change locked slot"}],
        [{"slot": 3, "media_id": "invented", "reason": "unknown media"}],
        [{"slot": 3, "media_id": "calm", "reason": "x"}] * 2,
    ]:
        with pytest.raises(ValueError):
            validate_suggestions({"assignments": assignments}, plan["timeline"], plan["media"], {0, 1, 2})
    valid = validate_suggestions({"assignments": [{"slot": 3, "media_id": "energy", "reason": "motion"}]}, plan["timeline"], plan["media"], {0, 1, 2})
    assert valid[3]["media_id"] == "energy"


def test_ai_failure_falls_back(monkeypatch, demo_path, tmp_path):
    project = load_project(demo_path)
    project.ai.enabled, project.ai.model = True, "test-vision"
    def unavailable(*args, **kwargs):
        raise TimeoutError("test service unavailable")
    monkeypatch.setattr("mvbuild.pipeline.suggest", unavailable)
    result = analyze(project, tmp_path / "fallback.json")
    assert result["ai"]["status"] == "fallback"
    assert result["timeline"][0]["media_id"] == "calm"
    assert len(result["timeline"]) > 3


def test_reject_timeline_gap_and_invalid_override(analyzed):
    project, original = analyzed
    plan = copy.deepcopy(original)
    plan["timeline"][1]["start"] += 0.1
    with pytest.raises(ValueError, match="contiguous"):
        validate_plan(plan)
    changed = project.model_copy(deep=True)
    changed.overrides[2].source_start = 100
    with pytest.raises(ValueError, match="source_start"):
        arrange(changed, original["timeline"], original["media"])


def test_size_estimate_uses_audio_and_bits_to_bytes():
    estimate = estimate_size(60, 8000, 192)
    assert estimate["target_bytes"] == 62_668_800
    assert estimate["estimated_mib"] == pytest.approx(59.77, abs=0.01)


@pytest.mark.parametrize("container,codec", [("mp4", "h264"), ("mkv", "hevc"), ("webm", "vp9")])
def test_render_mixed_sources_and_codecs(container, codec, analyzed, tmp_path):
    import av
    from mvbuild.media import run_ffmpeg
    _, base = analyzed
    plan = copy.deepcopy(base)
    plan["export"] = ExportSettings(width=160, height=90, fps=12, container=container, codec=codec, video_kbps=250, audio_kbps=64).model_dump()
    plan["duration"] = 3.0
    plan["music"] = [{**base["music"][0], "duration": 1.5}, {**base["music"][1], "duration": 1.5}]
    plan["timeline"] = []
    for index, media_id in enumerate(["calm", "motion", "energy", "motion"]):
        plan["timeline"].append({"index": index, "start": index * 0.75, "end": (index + 1) * 0.75, "duration": 0.75,
                                 "media_id": media_id, "source_start": 0,
                                 "transition": {"name": ["fade", "cut", "wipeleft", "cut"][index], "duration": 0.2}})
    # Selected short GIF range has to loop; selected short video has to freeze.
    for medium in plan["media"]:
        if medium["kind"] != "image":
            medium["source_end"], medium["duration"] = 0.25, 0.25
    output = tmp_path / f"result.{container}"
    result = render(plan, output)
    assert result["duration"] == pytest.approx(3, abs=0.1)
    with av.open(str(output)) as video:
        assert len(video.streams.audio) == 1
        assert video.streams.video[0].width == 160
        assert video.streams.video[0].height == 90
        assert video.streams.video[0].codec_context.name == {"h264": "h264", "hevc": "hevc", "vp9": "vp9"}[codec]
        assert len(list(video.decode(video=0))) == 36
    samples = np.frombuffer(run_ffmpeg(["-i", str(output), "-vn", "-ac", "1", "-ar", "22050", "-f", "f32le", "pipe:1"]), dtype="<f4")
    assert len(samples) / 22050 == pytest.approx(3, abs=0.12)
    assert np.sqrt(np.mean(samples ** 2)) > 0.01
    with pytest.raises(ValueError, match="already exists"):
        render(plan, output)


def test_full_demo_preserves_every_output_frame(analyzed, tmp_path):
    import av
    _, original = analyzed
    plan = copy.deepcopy(original)
    plan["export"].update(width=160, height=90)
    output = tmp_path / "demo.mp4"
    result = render(plan, output)
    assert result["duration"] == pytest.approx(12, abs=0.001)
    with av.open(str(output)) as video:
        assert len(list(video.decode(video=0))) == 288


def test_all_transition_names_in_one_timeline(analyzed, tmp_path):
    import av
    _, original = analyzed
    plan = copy.deepcopy(original)
    names = ["cut", "fade", "dissolve", "wipeleft", "wiperight", "slideleft", "circleopen", "fadeblack", "pixelize", "cut"]
    plan["export"].update(width=160, height=90, fps=24)
    plan["duration"] = 5
    plan["music"] = [{**original["music"][0], "duration": 5}]
    plan["timeline"] = [
        {"index": i, "start": i / 2, "end": (i + 1) / 2, "duration": 0.5,
         "media_id": "calm" if i % 2 else "energy", "source_start": 0,
         "transition": {"name": name, "duration": 0.125}}
        for i, name in enumerate(names)
    ]
    output = tmp_path / "effects.mp4"
    render(plan, output)
    with av.open(str(output)) as video:
        frames = list(video.decode(video=0))
        assert len(frames) == 120
        assert all(frame.to_ndarray(format="rgb24").mean() > 5 for frame in frames[::12])


def test_plan_output_cannot_overwrite_project(monkeypatch, demo_path):
    from mvbuild.cli import main
    original = demo_path.read_bytes()
    monkeypatch.setattr("sys.argv", ["mvbuild", "analyze", str(demo_path), "--plan", str(demo_path)])
    assert main() == 1
    assert demo_path.read_bytes() == original


def test_deleted_markers_stay_excluded_when_rebuilding(analyzed):
    _, plan = analyzed
    settings = BeatSettings(mode="manual", manual_markers=[4, 8], excluded_markers=[4, 8])
    slots = make_slots(plan["music"], settings, 24)
    assert [s["start"] for s in slots] == [0]
    assert slots[0]["end"] == 12


def test_independent_video_gaps_and_deleted_music_render(analyzed, tmp_path):
    import av
    from mvbuild.media import run_ffmpeg
    _, base = analyzed
    plan = copy.deepcopy(base)
    plan["export"].update(width=160, height=90, fps=24)
    plan["duration"] = 2
    plan["music"] = []
    plan["timeline"] = [{"index":0, "start":0.5, "end":1.5, "duration":1,
                         "media_id":"calm", "source_start":0,
                         "transition":{"name":"cut","duration":0}}]
    output = tmp_path / "independent.mp4"
    render(plan, output)
    with av.open(str(output)) as video:
        frames = [frame.to_ndarray(format="rgb24") for frame in video.decode(video=0)]
    assert len(frames) == 48
    assert frames[0].mean() < 2
    assert frames[24].mean() > 5
    assert frames[-1].mean() < 2
    samples = np.frombuffer(run_ffmpeg(["-i", str(output), "-vn", "-ac", "1", "-ar", "22050", "-f", "f32le", "pipe:1"]), dtype="<f4")
    assert np.max(np.abs(samples)) < .001


def test_audio_offset_produces_real_silence_and_preserves_timing(analyzed, tmp_path):
    from mvbuild.media import run_ffmpeg
    _, base = analyzed
    plan = copy.deepcopy(base)
    plan["export"].update(width=160, height=90, fps=24)
    plan["duration"] = 3
    plan["music"] = [{**base["music"][0], "offset": 1, "duration": 1, "source_end": 1}]
    plan["timeline"] = [{"index":0,"start":0,"end":3,"duration":3,"media_id":"calm","source_start":0,"transition":{"name":"cut","duration":0}}]
    output = tmp_path / "offset.mp4"
    render(plan, output)
    samples = np.frombuffer(run_ffmpeg(["-i",str(output),"-vn","-ac","1","-ar","22050","-f","f32le","pipe:1"]),dtype="<f4")
    assert np.max(np.abs(samples[:int(.9*22050)])) < .001
    assert np.sqrt(np.mean(samples[int(1.1*22050):int(1.9*22050)]**2)) > .01
    assert np.max(np.abs(samples[int(2.1*22050):])) < .001
    slots = make_slots(plan["music"], BeatSettings(mode="manual"), 24)
    assert slots[-1]["end"] == 2
    assert 1 in [s["start"] for s in slots]
