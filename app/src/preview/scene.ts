import type { Plan, Slot } from "../types";

export function transitionDuration(
  left: Slot,
  right: Slot,
  fps: number,
): number {
  if (left.transition.name === "cut") return 0;
  return Math.max(
    0,
    Math.floor(
      Math.min(
        left.transition.duration,
        left.duration / 2,
        right.duration / 2,
      ) *
        fps +
        1e-6,
    ) / fps,
  );
}

export function sceneAt(plan: Plan, time: number) {
  const at = Math.max(0, Math.min(time, plan.duration - 1 / plan.export.fps));
  const index = plan.timeline.findIndex((s) => at >= s.start && at < s.end);
  const current = index >= 0 ? plan.timeline[index] : {index:-1,start:at,end:at+1,duration:1,source_start:0,media_id:'__blank',transition:{name:'cut' as const,duration:0},energy:0,boundary:'gap',locked:false,reason:'空白画面',score:0};
  const previous = index > 0 && Math.abs(plan.timeline[index-1].end-current.start)<1e-5 ? plan.timeline[index - 1] : undefined;
  const duration = previous
    ? transitionDuration(previous, current, plan.export.fps)
    : 0;
  const transitioning =
    !!previous && duration > 0 && at < current.start + duration;
  return {
    at,
    current,
    previous: transitioning ? previous : undefined,
    progress: transitioning ? (at - current.start) / duration : 1,
    transition: transitioning ? previous!.transition.name : ("cut" as const),
  };
}

export function gifFrameIndex(ends: number[], seconds: number): number {
  const duration = ends.at(-1) ?? 0;
  if (!duration) return 0;
  const position = ((seconds % duration) + duration) % duration;
  const index = ends.findIndex((end) => position < end - 1e-8);
  return index < 0 ? 0 : index;
}
