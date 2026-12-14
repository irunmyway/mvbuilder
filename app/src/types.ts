export interface Track {
  id?: string | null;
  path: string;
  /** Start on the music timeline; omitted in legacy projects. */
  offset?: number;
  start: number;
  end: number | null;
}
export interface Medium extends Track {
  id: string;
  tags: string[];
}
export type TransitionName =
  | "cut"
  | "fade"
  | "dissolve"
  | "wipeleft"
  | "wiperight"
  | "slideleft"
  | "circleopen"
  | "fadeblack"
  | "pixelize";
export interface Transition {
  name: TransitionName;
  duration: number;
}
export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
  container: "mp4" | "mkv" | "webm";
  codec: "h264" | "hevc" | "vp9";
  video_kbps: number;
  audio_kbps: number;
  fit: "contain" | "cover";
}
export interface Project {
  music: Track[];
  media: Medium[];
  beats: {
    mode: "auto" | "merge" | "manual";
    manual_markers: number[];
    excluded_markers?: number[];
    beats_per_cut: number;
    min_cut: number;
    max_cut: number;
  };
  transition: Transition;
  overrides: {
    slot: number;
    media_id: string;
    source_start: number;
    transition?: Transition;
  }[];
  export: ExportSettings;
  ai: { enabled: boolean; model: string; base_url: string; timeout: number };
  theme: string;
}
export interface AssetInfo {
  path: string;
  kind: "audio" | "image" | "gif" | "video";
  duration: number | null;
  width: number;
  height: number;
  thumbnail?: string;
  waveform?: number[];
  preview?: string;
}
export interface AnalyzedMedium {
  id: string;
  path: string;
  kind: "image" | "gif" | "video";
  width: number;
  height: number;
  source_start: number;
  source_end: number | null;
  duration: number | null;
  brightness: number;
  saturation: number;
  motion: number;
  thumbnail: string;
  tags: string[];
}
export interface MusicAnalysis {
  id?: string | null;
  path: string;
  source_start: number;
  source_end: number;
  offset: number;
  duration: number;
  bpm: number | null;
  beat_confidence: number;
  beats: number[];
  energy: { time: number; value: number }[];
  warning: string | null;
}
export interface TimelineMarker {
  frame: number;
  time: number;
  kind: "beat" | "manual" | "cut";
}
export type TrackFocus = "timeline" | "library" | "audio" | "markers";
export type DragPayload =
  | { kind: "media"; ids: string[] }
  | { kind: "audio"; paths: string[] }
  | { kind: "audio-clips" | "video-clips"; indices: number[]; anchorTime: number };
export interface Slot {
  id?: string;
  index: number;
  start: number;
  end: number;
  duration: number;
  energy: number;
  boundary: string;
  media_id: string;
  source_start: number;
  score: number;
  locked: boolean;
  reason: string;
  transition: Transition;
}
export interface Plan {
  schema_version: number;
  duration: number;
  audio_duration: number;
  timebase: { unit: string; fps: number; quantized_to_frames: boolean };
  music: MusicAnalysis[];
  media: AnalyzedMedium[];
  timeline: Slot[];
  ai: { enabled: boolean; status: string; error?: string };
  export: ExportSettings;
  warnings: string[];
  size_estimate: { estimated_mib: number };
  limitations?: string[];
}
export interface Document {
  format: "frameflow";
  version: 1;
  name: string;
  project: Project;
  plan: Plan | null;
  assets: AssetInfo[];
}
export interface JobEvent {
  id: string;
  stage: string;
  message: string;
  progress?: number;
  result?: unknown;
  error?: string;
}
export interface JobRequest {
  kind: "probe" | "analyze" | "render" | "demo";
  paths?: string[];
  project?: Project;
  plan?: Plan;
  output?: string;
  preview?: boolean;
}
