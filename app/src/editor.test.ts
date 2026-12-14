import { describe, expect, it } from "vitest";
import { browserDemo } from "./demo";
import {
  assignMedia,
  estimateMiB,
  moveBoundary,
  removeBoundary,
  splitSlot,
} from "./editor";

describe("frame-aligned timeline editing", () => {
  it("replaces a slot with a real asset and locks the assignment", () => {
    const plan = browserDemo().plan!;
    const changed = assignMedia(plan, 1, "night");
    expect(changed.timeline[1].media_id).toBe("night");
    expect(changed.timeline[1].locked).toBe(true);
    expect(changed.timeline[1].start).toBe(2);
    expect(plan.timeline[1].media_id).toBe("dunes");
    expect(() => assignMedia(plan, 1, "unknown")).toThrow();
  });
  it("splits at the nearest frame without changing the full duration", () => {
    const plan = browserDemo().plan!;
    const changed = splitSlot(plan, 1.013);
    expect(changed.timeline).toHaveLength(7);
    expect(changed.timeline[0].end).toBe(1);
    expect(changed.timeline[1].start).toBe(1);
    expect(changed.timeline.reduce((n, s) => n + s.duration, 0)).toBe(12);
    expect(changed.music).toEqual(plan.music);
    expect(changed.timeline.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it("ignores a split on an existing boundary or outside the timeline", () => {
    const plan = browserDemo().plan!;
    expect(splitSlot(plan, 2)).toBe(plan);
    expect(splitSlot(plan, -1)).toBe(plan);
    expect(splitSlot(plan, 12)).toBe(plan);
  });
  it("moving a boundary cannot create overlap or a zero-length clip", () => {
    const plan = browserDemo().plan!;
    for (const time of [-1, 1.101, 99]) {
      const changed = moveBoundary(plan, 1, time);
      expect(changed.timeline[0].end).toBe(changed.timeline[1].start);
      expect(changed.timeline[0].duration).toBeGreaterThan(0);
      expect(changed.timeline[1].duration).toBeGreaterThan(0);
      expect(changed.timeline.reduce((n, s) => n + s.duration, 0)).toBeCloseTo(
        12,
      );
      expect(changed.timeline[1].start * 24).toBeCloseTo(
        Math.round(changed.timeline[1].start * 24),
      );
    }
  });
  it("deleting a boundary joins its neighbors and keeps total duration", () => {
    const changed = removeBoundary(browserDemo().plan!, 2);
    expect(changed.timeline).toHaveLength(5);
    expect(changed.timeline[1].start).toBe(2);
    expect(changed.timeline[1].end).toBe(6);
    expect(changed.timeline[1].media_id).toBe("dunes");
    expect(changed.timeline.reduce((n, s) => n + s.duration, 0)).toBe(12);
  });
  it("size estimate accounts for audio bitrate and bits-to-bytes conversion", () => {
    const settings = browserDemo().project.export;
    expect(estimateMiB(60, settings)).toBeCloseTo(59.77, 2);
  });
});
