import { describe, expect, it } from "vitest";
import { browserDemo } from "./demo";
import {
  addAudio,
  collectMarkers,
  deleteAudio,
  deleteMarkers,
  normalizeDocument,
  placeMedia,
  moveAudioClips,
  moveVideoClips,
  deleteVideoClips,
  positionClips,
  splitAudio,
  trimAudio,
  wheelZoom,
} from "./timeline-editing";
import { createProjectTab, switchWorkspace } from "./useWorkspace";

describe("independent tracks", () => {
  it("deletes beats and cuts in one operation without changing music duration", () => {
    const doc = browserDemo(),
      fps = doc.project.export.fps;
    const changed = deleteMarkers(doc, [
      Math.round(0.25 * fps),
      4 * fps,
      8 * fps,
    ]);
    expect(changed.plan!.duration).toBe(12);
    expect(changed.plan!.timeline).toHaveLength(4);
    expect(changed.project.beats.manual_markers).toEqual([]);
    expect(
      collectMarkers(changed).some((m) => [0.25, 4, 8].includes(m.time)),
    ).toBe(false);
    expect(changed.project.beats.excluded_markers).toEqual([0.25, 4, 8]);
    expect(doc.plan!.timeline).toHaveLength(6);
  });
  it("deletes all markers and merges the visual cuts, keeping audio intact", () => {
    const doc = browserDemo();
    const next = deleteMarkers(
      doc,
      collectMarkers(doc).map((m) => m.frame),
    );
    expect(collectMarkers(next)).toEqual([]);
    expect(next.plan!.timeline).toHaveLength(1);
    expect(next.plan!.music[0].duration).toBe(12);
  });
  it("removes audio without destroying the visual edit or imported source", () => {
    const doc = normalizeDocument(browserDemo()),
      next = deleteAudio(doc, [0]);
    expect(next.project.music).toEqual([]);
    expect(next.plan!.music).toEqual([]);
    expect(next.plan!.timeline).toEqual(doc.plan!.timeline);
    expect(next.assets).toEqual(doc.assets);
    const restored = addAudio(next, [doc.assets[0].path], 0);
    expect(restored.plan!.audio_duration).toBe(12);
  });
  it("splits, trims and reorders clips with correct source offsets and beats", () => {
    let next = splitAudio(normalizeDocument(browserDemo()), 4);
    expect(next.project.music.map((t) => [t.start, t.end])).toEqual([
      [0, 4],
      [4, 12],
    ]);
    next = trimAudio(next, 1, "start", 5);
    expect(next.plan!.music[1].offset).toBe(4);
    expect(next.plan!.music[1].beats[0]).toBe(4.25);
    next = moveAudioClips(next, [1], -4);
    expect(next.project.music.map((t) => t.start)).toEqual([5, 0]);
    expect(next.plan!.music[1].offset).toBe(7);
    expect(next.plan!.timeline).toHaveLength(6);
  });
  it("places media into an unarranged empty track and preserves source metadata", () => {
    const doc = browserDemo();
    doc.project.music = [];
    doc.plan = null;
    const next = placeMedia(doc, ["coast", "night"], 2);
    expect(next.plan!.duration).toBe(8);
    expect(
      next.plan!.timeline.map((s) => [s.start, s.end, s.media_id]),
    ).toEqual([
      [2, 5, "coast"],
      [5, 8, "night"],
    ]);
    expect(next.plan!.media.find((m) => m.id === "coast")!.kind).toBe("image");
  });
  it("bounds zoom and keeps it reversible away from limits", () => {
    expect(wheelZoom(20, 120)).toBeLessThan(20);
    expect(wheelZoom(55, -120)).toBeGreaterThan(55);
    expect(wheelZoom(wheelZoom(55, -100), 100)).toBeCloseTo(55);
    expect(wheelZoom(400, -120)).toBe(400);
    expect(wheelZoom(12, 120)).toBe(12);
  });
  it("switches projects without modifying documents or undo history", () => {
    const first = createProjectTab(browserDemo()),
      second = createProjectTab(browserDemo());
    first.history = [browserDemo()];
    second.doc.name = "第二个项目";
    const original = { activeId: first.id, tabs: [first, second] };
    const changed = switchWorkspace(original, second.id);
    expect(changed.activeId).toBe(second.id);
    expect(changed.tabs).toBe(original.tabs);
    expect(changed.tabs[0].history).toHaveLength(1);
    expect(switchWorkspace(changed, "missing")).toBe(changed);
  });
  it("moving audio right leaves leading silence and survives document serialization",()=>{
    const doc=normalizeDocument(browserDemo()), moved=moveAudioClips(doc,[0],2.5);
    expect(moved.plan!.music[0].offset).toBe(2.5);
    expect(moved.plan!.music[0].beats[0]).toBe(2.75);
    expect(moved.plan!.duration).toBe(14.5);
    expect(normalizeDocument(JSON.parse(JSON.stringify(moved))).project.music[0].offset).toBe(2.5);
    expect(moved.plan!.timeline).toEqual(doc.plan!.timeline);
  });
  it("moving visual clips preserves source trim, duration and an empty start",()=>{
    const doc=normalizeDocument(browserDemo()), moved=moveVideoClips(doc,[0],1);
    const clip=moved.plan!.timeline.find(s=>s.id===doc.plan!.timeline[0].id)!;
    expect(clip.start).toBe(1);expect(clip.end).toBe(3);
    expect(clip.source_start).toBe(doc.plan!.timeline[0].source_start);
    expect(moved.plan!.timeline).toHaveLength(6);
    expect(moved.plan!.timeline.every((s,i,list)=>!i||s.start>=list[i-1].end)).toBe(true);
    expect(moved.plan!.music).toMatchObject(doc.plan!.music);
  });
  it("deleting visual clips leaves a gap without deleting their source",()=>{
    const doc=normalizeDocument(browserDemo()),next=deleteVideoClips(doc,[0]);
    expect(next.plan!.timeline[0].start).toBe(2);
    expect(next.project.media).toEqual(doc.project.media);
  });
  it("group movement preserves spacing and snaps the earliest clip at zero",()=>{
    const spans=[{start:1,duration:2},{start:5,duration:2},{start:8,duration:1}];
    expect(positionClips(spans,[0,1],-9,24)).toEqual([0,4,8]);
    expect(positionClips(spans,[0,1],4,24)).toEqual([5,9,8]);
  });

});
