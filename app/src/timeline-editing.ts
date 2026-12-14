import type {
  AssetInfo,
  Document,
  MusicAnalysis,
  Plan,
  Slot,
  TimelineMarker,
  Track,
} from "./types";
import { quantize, removeBoundary, splitSlot } from "./editor";

export const clipLength = (track: Track, assets: AssetInfo[]) =>
  Math.max(
    0,
    (track.end ?? assets.find((a) => a.path === track.path)?.duration ?? 0) -
      track.start,
  );
export function normalizeDocument(doc: Document): Document {
  let cursor = 0;
  const music = doc.project.music.map((track,index) => {
    const offset = track.offset ?? doc.plan?.music[index]?.offset ?? cursor;
    cursor = offset + clipLength(track,doc.assets);
    return {...track,id:track.id??crypto.randomUUID(),offset};
  });
  return {...doc,plan:doc.plan?{...doc.plan,timeline:doc.plan.timeline.map(s=>({...s,id:s.id??crypto.randomUUID()}))}:null,
    project:{...doc.project,music,beats:{...doc.project.beats,excluded_markers:doc.project.beats.excluded_markers??[]}}};
}

export function syncDraft(doc: Document): Document {
  doc = normalizeDocument(doc);
  let extent = 0;
  const old = doc.plan;
  const music: MusicAnalysis[] = doc.project.music.map((track) => {
    const offset = track.offset ?? 0;
    const length = clipLength(track, doc.assets),
      end = track.start + length;
    const prior =
      old?.music.find((m) => m.id === track.id && m.path === track.path) ??
      old?.music.find(
        (m) =>
          m.path === track.path &&
          m.source_start <= track.start + 0.001 &&
          m.source_end >= end - 0.001,
      );
    const toNewTime = (time: number) =>
      offset + prior!.source_start + time - prior!.offset - track.start;
    const asset = doc.assets.find((a) => a.path === track.path);
    const result: MusicAnalysis = {
      id: track.id,
      path: track.path,
      source_start: track.start,
      source_end: end,
      offset,
      duration: length,
      bpm: prior?.bpm ?? null,
      beat_confidence: prior?.beat_confidence ?? 0,
      warning: prior?.warning ?? null,
      beats:
        prior?.beats
          .map(toNewTime)
          .filter((t) => t >= offset && t < offset + length) ?? [],
      energy:
        prior?.energy
          .map((e) => ({ ...e, time: toNewTime(e.time) }))
          .filter((e) => e.time >= offset && e.time < offset + length) ??
        (asset?.waveform ?? []).map((value, i) => ({
          time: offset + (i / asset!.waveform!.length) * length,
          value,
        })),
    };
    extent = Math.max(extent,offset + length);
    return result;
  });
  const media = doc.project.media.map((item) => {
    const asset = doc.assets.find((a) => a.path === item.path),
      prior = old?.media.find((m) => m.id === item.id);
    const still = asset?.kind === "image" || prior?.kind === "image";
    const end = still
      ? null
      : (item.end ?? asset?.duration ?? prior?.source_end ?? 3);
    return {
      id: item.id,
      path: item.path,
      kind: still
        ? ("image" as const)
        : asset?.kind === "gif" || prior?.kind === "gif"
          ? ("gif" as const)
          : ("video" as const),
      width: asset?.width ?? prior?.width ?? 1920,
      height: asset?.height ?? prior?.height ?? 1080,
      source_start: item.start,
      source_end: end,
      duration: end === null ? null : end - item.start,
      brightness: prior?.brightness ?? 0.5,
      saturation: prior?.saturation ?? 0.5,
      motion: prior?.motion ?? 0,
      tags: item.tags,
      thumbnail: asset?.thumbnail ?? prior?.thumbnail ?? item.path,
    };
  });
  const timeline = (old?.timeline ?? [])
    .filter((s) => media.some((m) => m.id === s.media_id))
    .map((s, index) => ({ ...s, index }));
  const duration = quantize(
    Math.max(extent, ...timeline.map((s) => s.end), 0),
    doc.project.export.fps,
  );
  const plan: Plan = {
    schema_version: 1,
    duration,
    audio_duration: extent,
    timebase: {
      unit: "seconds",
      fps: doc.project.export.fps,
      quantized_to_frames: true,
    },
    music,
    media,
    timeline,
    export: doc.project.export,
    ai: old?.ai ?? { enabled: false, status: "disabled" },
    warnings: old?.warnings ?? [],
    size_estimate: { estimated_mib: 0 },
  };
  return { ...doc, plan: duration > 0 ? plan : null };
}

export function collectMarkers(doc: Document): TimelineMarker[] {
  const fps = doc.project.export.fps,
    max = doc.plan?.duration ?? 0;
  const excluded = new Set(
    (doc.project.beats.excluded_markers ?? []).map((t) => Math.round(t * fps)),
  );
  const markers = new Map<number, TimelineMarker>();
  const add = (time: number, kind: TimelineMarker["kind"]) => {
    const frame = Math.round(time * fps);
    if (frame > 0 && frame < Math.round(max * fps) && !excluded.has(frame))
      markers.set(frame, { frame, time: frame / fps, kind });
  };
  doc.plan?.music.forEach((m) => m.beats.forEach((t) => add(t, "beat")));
  doc.plan?.timeline.forEach((s) => add(s.start, "cut"));
  doc.project.beats.manual_markers.forEach((t) => add(t, "manual"));
  return [...markers.values()].sort((a, b) => a.frame - b.frame);
}

export function deleteMarkers(doc: Document, frames: number[]): Document {
  if (!doc.plan || !frames.length) return doc;
  const fps = doc.project.export.fps,
    selected = new Set(frames),
    matches = (t: number) => selected.has(Math.round(t * fps));
  let plan = doc.plan;
  const boundaries = plan.timeline
    .filter((s) => s.index > 0 && matches(s.start))
    .map((s) => s.index)
    .sort((a, b) => b - a);
  for (const index of boundaries) {
    const left = plan.timeline[index - 1],
      right = plan.timeline[index];
    if (Math.abs(left.end - right.start) < 1 / fps / 2)
      plan = removeBoundary(plan, index);
  }
  plan = {
    ...plan,
    music: plan.music.map((m) => ({
      ...m,
      beats: m.beats.filter((t) => !matches(t)),
    })),
  };
  return {
    ...doc,
    plan,
    project: {
      ...doc.project,
      beats: {
        ...doc.project.beats,
        manual_markers: doc.project.beats.manual_markers.filter(
          (t) => !matches(t),
        ),
        excluded_markers: [
          ...new Set([
            ...(doc.project.beats.excluded_markers ?? []),
            ...frames.map((f) => f / fps),
          ]),
        ].sort((a, b) => a - b),
      },
    },
  };
}

type Span = { start:number; duration:number };
/** Keep dropped clips fixed and push colliding clips right; never discard media. */
export function positionClips(spans:Span[],indices:number[],delta:number,fps:number):number[] {
  const selected = new Set(indices.filter(i=>spans[i]));
  if(!selected.size)return spans.map(s=>s.start);
  const movement=quantize(Math.max(delta,-Math.min(...[...selected].map(i=>spans[i].start))),fps);
  const starts=spans.map((s,i)=>quantize(s.start+(selected.has(i)?movement:0),fps));
  const occupied=[...selected].map(i=>({start:starts[i],end:starts[i]+spans[i].duration}));
  const stationary=spans.map((_,i)=>i).filter(i=>!selected.has(i)).sort((a,b)=>spans[a].start-spans[b].start);
  for(const i of stationary){
    let start=starts[i];
    for(const other of occupied.sort((a,b)=>a.start-b.start)){
      if(start<other.end-1e-6 && start+spans[i].duration>other.start+1e-6)start=other.end;
    }
    starts[i]=quantize(start,fps);
    occupied.push({start:starts[i],end:starts[i]+spans[i].duration});
  }
  return starts;
}
export function addAudio(doc:Document,paths:string[],at:number):Document {
  const next=normalizeDocument(doc), fps=next.project.export.fps;
  let cursor=at===Number.MAX_SAFE_INTEGER?Math.max(0,...next.project.music.map(t=>t.offset!+clipLength(t,next.assets))):Math.max(0,quantize(at,fps));
  const added=paths.map(path=>{
    const asset=next.assets.find(a=>a.path===path&&a.kind==="audio");
    if(!asset?.duration)throw new Error("请先导入有效的音乐文件");
    const track={id:crypto.randomUUID(),path,start:0,end:asset.duration,offset:cursor};
    cursor+=asset.duration;return track;
  });
  const music=[...next.project.music,...added], indices=added.map((_,i)=>next.project.music.length+i);
  const starts=positionClips(music.map(t=>({start:t.offset!,duration:clipLength(t,next.assets)})),indices,0,fps);
  return syncDraft({...next,project:{...next.project,music:music.map((t,i)=>({...t,offset:starts[i]})).sort((a,b)=>a.offset-b.offset)}});
}
export function moveAudioClips(doc:Document,indices:number[],delta:number):Document {
  const next=normalizeDocument(doc),music=next.project.music;
  const starts=positionClips(music.map(t=>({start:t.offset!,duration:clipLength(t,next.assets)})),indices,delta,next.project.export.fps);
  return syncDraft({...next,project:{...next.project,music:music.map((t,i)=>({...t,offset:starts[i]})).sort((a,b)=>a.offset-b.offset)}});
}
export function moveVideoClips(doc:Document,indices:number[],delta:number):Document {
  const next=normalizeDocument(doc);if(!next.plan)return next;
  const timeline=next.plan.timeline,starts=positionClips(timeline,indices,delta,next.project.export.fps);
  return syncDraft({...next,plan:{...next.plan,timeline:timeline.map((s,i)=>({...s,start:starts[i],end:starts[i]+s.duration,locked:true})).sort((a,b)=>a.start-b.start)}});
}
export function deleteVideoClips(doc:Document,indices:number[]):Document {
  if(!doc.plan)return doc;
  return syncDraft({...doc,plan:{...doc.plan,timeline:doc.plan.timeline.filter((_,i)=>!indices.includes(i))}});
}
export function duplicateVideoClips(doc:Document,indices:number[],at:number):Document {
  const next=normalizeDocument(doc);if(!next.plan)return next;
  const selected=next.plan.timeline.filter((_,i)=>indices.includes(i));if(!selected.length)return next;
  const delta=quantize(at-Math.min(...selected.map(s=>s.start)),next.project.export.fps);
  const copies=selected.map(s=>({...s,id:crypto.randomUUID(),start:s.start+delta,end:s.end+delta}));
  const count=next.plan.timeline.length;
  return moveVideoClips({...next,plan:{...next.plan,timeline:[...next.plan.timeline,...copies]}},copies.map((_,i)=>count+i),0);
}
export function deleteAudio(doc:Document,indices:number[]):Document {
  const next=normalizeDocument(doc);
  return syncDraft({...next,project:{...next.project,music:next.project.music.filter((_,i)=>!indices.includes(i))}});
}
export function moveMarkers(doc:Document,frames:number[],at:number):Document {
  if(!doc.plan||!frames.length)return doc;
  const fps=doc.project.export.fps;
  const delta=Math.max(1-Math.min(...frames),Math.min(Math.round(at*fps)-Math.min(...frames),Math.round(doc.plan.duration*fps)-1-Math.max(...frames)));
  const targets=frames.map(f=>(f+delta)/fps);
  let next=deleteMarkers(doc,frames),plan=next.plan!;
  for(const time of targets)plan=splitSlot(plan,time);
  return {...next,plan,project:{...next.project,beats:{...next.project.beats,mode:"merge",
    manual_markers:[...new Set([...next.project.beats.manual_markers,...targets])].sort((a,b)=>a-b),
    excluded_markers:next.project.beats.excluded_markers?.filter(t=>!targets.some(at=>Math.round(t*fps)===Math.round(at*fps)))}}};
}

export function trimAudio(
  doc: Document,
  index: number,
  key: "start" | "end",
  value: number,
): Document {
  doc = normalizeDocument(doc);
  const track = doc.project.music[index];
  if (!track) return doc;
  const full =
    doc.assets.find((a) => a.path === track.path)?.duration ?? track.end ?? 0;
  const frame = 1 / doc.project.export.fps;
  const bounded =
    key === "start"
      ? Math.max(0, Math.min((track.end ?? full) - frame, value))
      : Math.min(full, Math.max(track.start + frame, value));
  return syncDraft({
    ...doc,
    project: {
      ...doc.project,
      music: doc.project.music.map((t, i) =>
        i === index
          ? { ...t, [key]: quantize(bounded, doc.project.export.fps) }
          : t,
      ),
    },
  });
}

export function splitAudio(doc: Document, at: number): Document {
  doc = normalizeDocument(doc);
  const fps = doc.project.export.fps,
    frame = 1 / fps;
  for (let i = 0; i < doc.project.music.length; i++) {
    const track = doc.project.music[i],
      length = clipLength(track, doc.assets),
      cut = quantize(at - (track.offset ?? 0), fps);
    if (cut >= frame && cut <= length - frame) {
      const position = track.start + cut;
      const music = [...doc.project.music];
      music.splice(
        i,
        1,
        { ...track, end: position },
        { ...track, id: crypto.randomUUID(), start: position, offset:(track.offset??0)+cut },
      );
      return syncDraft({ ...doc, project: { ...doc.project, music } });
    }
  }
  return doc;
}

export function placeMedia(doc: Document, ids: string[], at: number): Document {
  const draft = syncDraft(doc),
    fps = doc.project.export.fps;
  const plan =
    draft.plan ??
    ({
      schema_version: 1,
      duration: 0,
      audio_duration: 0,
      timebase: { unit: "seconds", fps, quantized_to_frames: true },
      music: [],
      media: [],
      timeline: [],
      ai: { enabled: false, status: "disabled" },
      export: doc.project.export,
      warnings: [],
      size_estimate: { estimated_mib: 0 },
    } as Plan);
  // syncDraft returns null for an empty timeline; derive the media catalogue independently.
  const catalogue = ids.map((id) => doc.project.media.find((m) => m.id === id));
  if (catalogue.some((m) => !m)) throw new Error("素材不存在");
  let cursor = Math.max(0, quantize(at, fps)),
    timeline = [...plan.timeline];
  for (const item of catalogue) {
    const asset = doc.assets.find((a) => a.path === item!.path);
    if (!asset) throw new Error("请先完成素材导入");
    const defaultLength =
      asset.kind === "image"
        ? 3
        : Math.max(1 / fps, (item!.end ?? asset.duration ?? 3) - item!.start);
    const length = Math.max(1 / fps, quantize(defaultLength, fps));
    const slot: Slot = {
      id: crypto.randomUUID(),
      index: 0,
      start: cursor,
      end: cursor + length,
      duration: length,
      media_id: item!.id,
      source_start: item!.start,
      locked: true,
      reason: "手工拖入素材",
      transition: { ...doc.project.transition },
      energy: 0,
      boundary: "manual",
      score: 0,
    };
    const pieces: Slot[] = [];
    for (const existing of timeline) {
      if (existing.end <= slot.start || existing.start >= slot.end) {
        pieces.push(existing);
        continue;
      }
      if (existing.start < slot.start)
        pieces.push({
          ...existing,
          end: slot.start,
          duration: slot.start - existing.start,
        });
      if (existing.end > slot.end) {
        const source = plan.media.find((m) => m.id === existing.media_id);
        const shifted = existing.source_start + slot.end - existing.start;
        pieces.push({
          ...existing,
          start: slot.end,
          duration: existing.end - slot.end,
          source_start:
            source?.kind === "image"
              ? 0
              : Math.min(shifted, (source?.source_end ?? shifted + 1) - 0.025),
        });
      }
    }
    timeline = [...pieces, slot]
      .sort((a, b) => a.start - b.start)
      .map((s, index) => ({ ...s, index }));
    cursor = slot.end;
  }
  return syncDraft({
    ...doc,
    plan: { ...plan, timeline, duration: Math.max(plan.duration, cursor) },
  });
}

export function wheelZoom(
  currentPixelsPerSecond: number,
  delta: number,
): number {
  return Math.max(
    12,
    Math.min(
      400,
      currentPixelsPerSecond *
        Math.exp(-Math.max(-120, Math.min(120, delta)) * 0.0025),
    ),
  );
}
