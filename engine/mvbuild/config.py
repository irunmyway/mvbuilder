from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Track(StrictModel):
    id: str | None = None
    path: str
    offset: float | None = Field(default=None, ge=0)
    start: float = Field(default=0, ge=0)
    end: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def check_range(self):
        if self.end is not None and self.end <= self.start:
            raise ValueError("music end must be greater than start")
        return self


class Media(Track):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    tags: list[str] = Field(default_factory=list)


class BeatSettings(StrictModel):
    beats_per_cut: int = Field(default=4, ge=1, le=32)
    min_cut: float = Field(default=1, ge=0.1, le=60)
    max_cut: float = Field(default=5, ge=0.1, le=60)
    manual_markers: list[float] = Field(default_factory=list)
    excluded_markers: list[float] = Field(default_factory=list)
    mode: Literal["auto", "merge", "manual"] = "auto"

    @model_validator(mode="after")
    def check_bounds(self):
        if self.max_cut < self.min_cut:
            raise ValueError("max_cut must be >= min_cut")
        if any(not math.isfinite(t) or t <= 0 for t in [*self.manual_markers, *self.excluded_markers]):
            raise ValueError("manual markers must be positive finite seconds")
        if self.manual_markers and self.mode == "auto":
            raise ValueError("set beats.mode to merge or manual to use manual_markers")
        return self


class Transition(StrictModel):
    name: Literal["cut", "fade", "dissolve", "wipeleft", "wiperight", "slideleft", "circleopen", "fadeblack", "pixelize"] = "fade"
    duration: float = Field(default=0.3, ge=0, le=3)


class Override(StrictModel):
    slot: int = Field(ge=0)
    media_id: str
    source_start: float = Field(default=0, ge=0)
    transition: Transition | None = None


class ExportSettings(StrictModel):
    width: int = Field(default=1080, ge=64, le=7680, multiple_of=2)
    height: int = Field(default=1920, ge=64, le=7680, multiple_of=2)
    fps: int = Field(default=30, ge=1, le=120)
    container: Literal["mp4", "mkv", "webm"] = "mp4"
    codec: Literal["h264", "hevc", "vp9"] = "h264"
    video_kbps: int = Field(default=8000, ge=100, le=200000)
    audio_kbps: int = Field(default=192, ge=32, le=512)
    fit: Literal["contain", "cover"] = "contain"

    @model_validator(mode="after")
    def check_codec(self):
        if self.container == "webm" and self.codec != "vp9":
            raise ValueError("WebM requires vp9 in this prototype")
        if self.codec == "vp9" and self.container == "mp4":
            raise ValueError("choose WebM or MKV for vp9")
        return self


class AISettings(StrictModel):
    enabled: bool = False
    model: str = ""
    base_url: str = "http://127.0.0.1:11434"
    timeout: float = Field(default=90, ge=1, le=600)

    @model_validator(mode="after")
    def check_model(self):
        if self.enabled and not self.model.strip():
            raise ValueError("ai.model is required when ai.enabled is true")
        return self


class Project(StrictModel):
    music: list[Track] = Field(min_length=1)
    media: list[Media] = Field(min_length=1)
    beats: BeatSettings = Field(default_factory=BeatSettings)
    transition: Transition = Field(default_factory=Transition)
    overrides: list[Override] = Field(default_factory=list)
    export: ExportSettings = Field(default_factory=ExportSettings)
    ai: AISettings = Field(default_factory=AISettings)
    theme: str = ""

    @model_validator(mode="after")
    def check_ids(self):
        ids = [m.id for m in self.media]
        if len(ids) != len(set(ids)):
            raise ValueError("media ids must be unique")
        slots = [o.slot for o in self.overrides]
        if len(slots) != len(set(slots)):
            raise ValueError("only one override is allowed per slot")
        if any(o.media_id not in ids for o in self.overrides):
            raise ValueError("override references an unknown media id")
        return self


def load_project(path: Path) -> Project:
    path = path.resolve()
    project = Project.model_validate_json(path.read_text(encoding="utf-8-sig"))
    for item in [*project.music, *project.media]:
        source = Path(item.path)
        source = source if source.is_absolute() else path.parent / source
        if not source.is_file():
            raise ValueError(f"File does not exist: {source}")
        item.path = str(source.resolve())
    return project


def save_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
