import type { ExportSettings, Plan, Project } from "./types";

export const PRESETS: Record<string, ExportSettings> = {
  short: {
    width: 1080,
    height: 1920,
    fps: 30,
    container: "mp4",
    codec: "h264",
    video_kbps: 8000,
    audio_kbps: 192,
    fit: "contain",
  },
  tv: {
    width: 1920,
    height: 1080,
    fps: 30,
    container: "mp4",
    codec: "h264",
    video_kbps: 12000,
    audio_kbps: 192,
    fit: "contain",
  },
  square: {
    width: 1080,
    height: 1080,
    fps: 30,
    container: "mp4",
    codec: "h264",
    video_kbps: 6000,
    audio_kbps: 192,
    fit: "contain",
  },
  web: {
    width: 1280,
    height: 720,
    fps: 30,
    container: "webm",
    codec: "vp9",
    video_kbps: 4000,
    audio_kbps: 128,
    fit: "contain",
  },
};
export const emptyProject = (): Project => ({
  music: [],
  media: [],
  beats: {
    mode: "merge",
    manual_markers: [],
    beats_per_cut: 4,
    min_cut: 1,
    max_cut: 5,
  },
  transition: { name: "fade", duration: 0.3 },
  overrides: [],
  export: { ...PRESETS.short },
  ai: {
    enabled: false,
    model: "",
    base_url: "http://127.0.0.1:11434",
    timeout: 90,
  },
  theme: "",
});
export const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;
export const seconds = (time: number) =>
  `${Math.floor(time / 60)
    .toString()
    .padStart(2, "0")}:${Math.floor(time % 60)
    .toString()
    .padStart(2, "0")}.${Math.floor((time % 1) * 100)
    .toString()
    .padStart(2, "0")}`;
export const estimateMiB = (duration: number, settings: ExportSettings) =>
  (((duration * (settings.video_kbps + settings.audio_kbps) * 1000) / 8) *
    1.02) /
  1048576;
export const quantize = (time: number, fps: number) =>
  Math.round(time * fps) / fps;

export function assignMedia(plan: Plan, index: number, id: string): Plan {
  const medium = plan.media.find((m) => m.id === id);
  if (!medium || !plan.timeline[index]) throw new Error("素材或时间段不存在");
  return {
    ...plan,
    timeline: plan.timeline.map((slot, i) =>
      i === index
        ? {
            ...slot,
            media_id: id,
            source_start: medium.source_start,
            locked: true,
            reason: "手工分配素材",
          }
        : slot,
    ),
  };
}

export function moveBoundary(plan: Plan, index: number, time: number): Plan {
  if (index <= 0 || index >= plan.timeline.length) return plan;
  const fps = plan.export.fps;
  const left = plan.timeline[index - 1],
    right = plan.timeline[index];
  const at = Math.max(
    left.start + 1 / fps,
    Math.min(right.end - 1 / fps, quantize(time, fps)),
  );
  return {
    ...plan,
    timeline: plan.timeline.map((s, i) =>
      i === index - 1
        ? { ...s, end: at, duration: at - s.start }
        : i === index
          ? { ...s, start: at, duration: s.end - at, boundary: "manual" }
          : s,
    ),
  };
}

export function splitSlot(plan: Plan, time: number): Plan {
  const at = quantize(time, plan.export.fps),
    frame = 1 / plan.export.fps;
  const index = plan.timeline.findIndex(
    (s) => at >= s.start + frame - 1e-6 && at <= s.end - frame + 1e-6,
  );
  if (index < 0) return plan;
  const slot = plan.timeline[index];
  const replacement = [
    { ...slot, end: at, duration: at - slot.start },
    { ...slot, id: crypto.randomUUID(), start: at, duration: slot.end - at, boundary: "manual" },
  ];
  const timeline = [
    ...plan.timeline.slice(0, index),
    ...replacement,
    ...plan.timeline.slice(index + 1),
  ].map((s, i) => ({ ...s, index: i }));
  return { ...plan, timeline };
}

export function removeBoundary(plan: Plan, index: number): Plan {
  if (index <= 0 || index >= plan.timeline.length) return plan;
  const previous = plan.timeline[index - 1],
    current = plan.timeline[index];
  const merged = {
    ...previous,
    end: current.end,
    duration: current.end - previous.start,
  };
  return {
    ...plan,
    timeline: [
      ...plan.timeline.slice(0, index - 1),
      merged,
      ...plan.timeline.slice(index + 1),
    ].map((s, i) => ({ ...s, index: i })),
  };
}

export function planToProject(plan: Plan, project: Project): Project {
  return {
    ...project,
    beats: {
      ...project.beats,
      mode: "manual",
      manual_markers: plan.timeline.slice(1).map((s) => s.start),
    },
    overrides: plan.timeline
      .filter((s) => s.locked)
      .map((s) => ({
        slot: s.index,
        media_id: s.media_id,
        source_start:
          s.source_start -
          (plan.media.find((m) => m.id === s.media_id)?.source_start ?? 0),
        transition: s.transition,
      })),
  };
}
