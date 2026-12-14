import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  ChevronRight,
  Download,
  Expand,
  FilePlus2,
  Flag,
  FolderOpen,
  Info,
  LoaderCircle,
  MonitorPlay,
  Pause,
  Play,
  Plus,
  Save,
  SkipBack,
  Sparkles,
  Volume2,
  WandSparkles,
  X,
} from "lucide-react";
import Library from "./components/Library";
import Inspector from "./components/Inspector";
import Timeline from "./components/Timeline";
import RealtimePreview from "./components/RealtimePreview";
import ContextMenu, {
  type MenuSpec,
  type MenuItem,
} from "./components/ContextMenu";
import {
  selectItems,
  contextSelection,
  type SelectionModifiers,
} from "./selection";
import { transitionDuration } from "./preview/scene";
import {
  assignMedia,
  basename,
  emptyProject,
  estimateMiB,
  moveBoundary,
  quantize,
  seconds,
  splitSlot,
} from "./editor";
import {
  cancelJob,
  chooseOutput,
  environment,
  mediaUrl,
  native,
  openDocument,
  pickFiles,
  runJob,
  saveDocument,
  restoreDocumentAssets,
} from "./bridge";
import { browserDemo } from "./demo";
import { useWorkspace } from "./useWorkspace";
import { usePointerDrag } from "./usePointerDrag";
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
  duplicateVideoClips,
  moveMarkers,
  splitAudio,
  syncDraft,
  trimAudio,
} from "./timeline-editing";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AssetInfo,
  Document,
  ExportSettings,
  JobEvent,
  JobRequest,
  Plan,
  Project,
  Slot,
  TrackFocus,
  DragPayload,
} from "./types";

const initial = (): Document => ({
  format: "frameflow",
  version: 1,
  name: "未命名作品",
  project: emptyProject(),
  plan: null,
  assets: [],
});
type Notice = { text: string; type: "info" | "error" | "success" };
const errors = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export default function App() {
  const workspace = useWorkspace(initial);
  const {
    doc,
    setDoc,
    history,
    setHistory,
    future,
    setFuture,
    filePath,
    setFilePath,
    dirty,
    setDirty,
  } = workspace;
  const [libraryTab, setLibraryTab] = useState<"media" | "music">("media"),
    [inspectorTab, setInspectorTab] = useState("clip");
  const [selected, setSelected] = useState(0),
    [selectedMedia, setSelectedMedia] = useState<string[]>([]);
  const [selectedSlots, setSelectedSlots] = useState<number[]>([0]);
  const [contextMenu, setContextMenu] = useState<MenuSpec | null>(null);
  const [selectedAudio, setSelectedAudio] = useState<number[]>([]);
  const [selectedMarkers, setSelectedMarkers] = useState<number[]>([]);
  const audioAnchor = useRef<number | undefined>(undefined),
    markerAnchor = useRef<number | undefined>(undefined);
  const [focusArea, setFocusArea] = useState<TrackFocus>("timeline");
  const slotAnchor = useRef(0),
    mediaAnchor = useRef<string | undefined>(undefined),
    stopPlaybackAt = useRef<number | null>(null);
  const [pauseOnMarker,setPauseOnMarker] = useState(()=>localStorage.getItem("frameflow.pauseOnMarker")==="true");
  useEffect(()=>{localStorage.setItem("frameflow.pauseOnMarker",String(pauseOnMarker));},[pauseOnMarker]);
  const [dragPreview,setDragPreview] = useState<{kind:"media"|"audio";start:number;duration:number}|null>(null);
  const [time, setTime] = useState(0),
    [playing, setPlaying] = useState(false),
    [zoom, setZoom] = useState(55);
  const [job, setJob] = useState<(JobEvent & { title: string }) | null>(null),
    [notice, setNotice] = useState<Notice | null>(null);
  const [engine, setEngine] = useState({
    available: false,
    error: "正在连接本地引擎",
    platform: "",
  });
  const [preview, setPreview] = useState<string>(),
    [showExport, setShowExport] = useState(false),
    [exportResult, setExportResult] = useState<{
      path: string;
      actual_mib: number;
      duration: number;
    } | null>(null);
  const [confirmAction, setConfirmAction] = useState<(() => void) | null>(null),
    [showHelp, setShowHelp] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null),
    videoRef = useRef<HTMLVideoElement>(null),
    playerRef = useRef<HTMLDivElement>(null),
    timeRef = useRef(0);
  timeRef.current = time;
  const duration =
    doc.plan?.duration ??
    doc.project.music.reduce(
      (n, t) =>
        n +
        Math.max(
          0,
          (t.end ?? doc.assets.find((a) => a.path === t.path)?.duration ?? 0) -
            t.start,
        ),
      0,
    );
  const currentTrack = doc.plan?.music.find(
    (t) => time >= t.offset && time < t.offset + t.duration,
  );
  const currentAudio = doc.assets.find((a) => a.path === currentTrack?.path);
  const exact = !!preview;
  const markers = collectMarkers(doc);
  const notify = (text: string, type: Notice["type"] = "info") =>
    setNotice({ text, type });
  useEffect(() => {
    setSelected((index) =>
      Math.max(0, Math.min(index, (doc.plan?.timeline.length ?? 1) - 1)),
    );
    setSelectedSlots((indices) =>
      indices.filter((index) => index < (doc.plan?.timeline.length ?? 0)),
    );
    setSelectedAudio((indices) =>
      indices.filter((i) => i < doc.project.music.length),
    );
    setSelectedMarkers((frames) =>
      frames.filter((frame) => markers.some((m) => m.frame === frame)),
    );
    setTime((at) => Math.min(at, duration));
  }, [doc.plan, duration]);
  useEffect(() => {
    environment()
      .then((result) =>
        setEngine({
          available: result.available,
          error: result.error ?? "",
          platform: result.platform,
        }),
      )
      .catch((e) =>
        setEngine({ available: false, error: errors(e), platform: "" }),
      );
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.type === "error" ? 12000 : 6000,
    );
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (workspace.anyDirty || job) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [workspace.anyDirty, job]);
  useEffect(() => {
    if (!native) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    getCurrentWindow()
      .onCloseRequested((event) => {
        if (!workspace.anyDirty && !job) return;
        event.preventDefault();
        setConfirmAction(() => () => {
          void getCurrentWindow().destroy();
        });
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [workspace.anyDirty, job]);
  const commit = (next: Document, options: {pause?:boolean} = {}) => {
    if (job) return;
    setHistory((h) => [...h.slice(-29), doc]);
    setFuture([]);
    setDoc(normalizeDocument(next));
    setDirty(true);
    setPreview(undefined);
    setExportResult(null);
    if(options.pause !== false)setPlaying(false);
  };
  const commitPlan = (plan: Plan) => {
    const overrides = plan.timeline
      .filter((s) => s.locked)
      .map((s) => ({
        slot: s.index,
        media_id: s.media_id,
        source_start:
          s.source_start -
          (plan.media.find((m) => m.id === s.media_id)?.source_start ?? 0),
        transition: s.transition,
      }));
    commit({ ...doc, plan, project: { ...doc.project, overrides } });
  };
  const replace = (next: Document, path?: string) => {
    workspace.openTab(normalizeDocument(next), path);
  };
  useEffect(() => {
    void restoreDocumentAssets(doc).catch((e) => notify(errors(e), "error"));
    setTime(0);
    timeRef.current = 0;
    stopPlaybackAt.current = null;
    setPlaying(false);
    setPreview(undefined);
    setSelected(0);
    setSelectedMedia([]);
    setSelectedSlots([]);
    setSelectedAudio([]);
    setSelectedMarkers([]);
    slotAnchor.current = 0;
    mediaAnchor.current = undefined;
    audioAnchor.current = undefined;
    markerAnchor.current = undefined;
    setContextMenu(null);
    setShowExport(false);
    setExportResult(null);
  }, [workspace.activeId]);
  const undo = () => {
    if (!history.length || job) return;
    setFuture((f) => [doc, ...f]);
    setDoc(history.at(-1)!);
    setHistory((h) => h.slice(0, -1));
    setDirty(true);
    setPreview(undefined);
    setPlaying(false);
  };
  const redo = () => {
    if (!future.length || job) return;
    setHistory((h) => [...h, doc]);
    setDoc(future[0]);
    setFuture((f) => f.slice(1));
    setDirty(true);
    setPreview(undefined);
    setPlaying(false);
  };
  const seek = (at: number) => {
    const next = quantize(
      Math.max(0, Math.min(duration, at)),
      doc.plan?.export.fps ?? doc.project.export.fps,
    );
    setTime(next);
    timeRef.current = next;
    if (exact && videoRef.current) videoRef.current.currentTime = next;
    if (currentTrack && audioRef.current)
      audioRef.current.currentTime =
        currentTrack.source_start + Math.max(0, next - currentTrack.offset);
  };
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(),
      frame = 0;
    const tick = (now: number) => {
      const next =
        exact && videoRef.current
          ? videoRef.current.currentTime
          : timeRef.current + (now - last) / 1000;
      last = now;
      if (next >= (stopPlaybackAt.current ?? duration)) {
        setTime(Math.min(duration, stopPlaybackAt.current ?? duration));
        stopPlaybackAt.current = null;
        setPlaying(false);
        return;
      }
      timeRef.current = next;
      setTime(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, exact]);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrack || exact || !playing) {
      audio.pause();
      return;
    }
    const expected =
      currentTrack.source_start + Math.max(0, time - currentTrack.offset);
    if (Math.abs(audio.currentTime - expected) > 0.25)
      audio.currentTime = expected;
    audio.play().catch(() => {});
  }, [
    currentTrack?.path,
    currentTrack?.offset,
    currentAudio?.preview,
    playing,
    exact,
    time,
  ]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (exact) {
      if (playing) video.play().catch(() => setPlaying(false));
      else video.pause();
      return;
    }
  }, [playing, exact]);
  const togglePlay = () => {
    stopPlaybackAt.current = null;
    if (!doc.plan) {
      notify("先导入音乐与素材并完成编排");
      return;
    }
    if (time >= duration) seek(0);
    setPlaying((v) => !v);
  };
  const task = async (request: JobRequest, title: string) => {
    setPlaying(false);
    setJob({ id: "", stage: "starting", message: "准备中…", title });
    try {
      return await runJob(request, (event) => setJob({ ...event, title }));
    } finally {
      setJob(null);
    }
  };
  const importPaths = async (
    paths: string[],
    target?: { kind: "audio" | "media"; at: number },
  ) => {
    if (job || !paths.length) return;
    try {
      const result = (await task({ kind: "probe", paths }, "导入素材")) as {
        assets: AssetInfo[];
        errors: { path: string; error: string }[];
      };
      let next = {
        ...doc,
        project: structuredClone(doc.project),
        assets: [...doc.assets],
      };
      const audio: string[] = [],
        media: string[] = [];
      for (const asset of result.assets) {
        if (target && (asset.kind === "audio") !== (target.kind === "audio")) {
          result.errors.push({
            path: asset.path,
            error:
              target.kind === "audio"
                ? "请将画面素材放入画面轨道"
                : "请将音乐放入音乐轨道",
          });
          continue;
        }
        const old = next.assets.findIndex((a) => a.path === asset.path);
        if (old >= 0) next.assets[old] = asset;
        else next.assets.push(asset);
        if (asset.kind === "audio") audio.push(asset.path);
        else {
          let item = next.project.media.find((m) => m.path === asset.path);
          if (!item) {
            item = {
              id: "m_" + crypto.randomUUID().replaceAll("-", ""),
              path: asset.path,
              start: 0,
              end: null,
              tags: [],
            };
            next.project.media.push(item);
          }
          media.push(item.id);
        }
      }
      if (audio.length)
        next = addAudio(next, audio, target?.at ?? Number.MAX_SAFE_INTEGER);
      if (media.length && target?.kind === "media")
        next = placeMedia(next, media, target.at);
      else next = syncDraft(next);
      if (audio.length || media.length) commit(normalizeDocument(next));
      setLibraryTab(
        target?.kind === "audio" || audio.length ? "music" : "media",
      );
      if (result.errors.length)
        notify(
          result.errors
            .map((e) => basename(e.path) + "：" + e.error)
            .join("；"),
          "error",
        );
      else notify("已导入 " + result.assets.length + " 个文件", "success");
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const importFiles = async (kind: "audio" | "media") => {
    try {
      await importPaths(await pickFiles(kind));
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const dropTarget = (x: number, y: number) => {
    const element = window.document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-drop-track]");
    if (!element) return null;
    const canvas = element.closest<HTMLElement>(".timeline-canvas")!;
    const rect = canvas.getBoundingClientRect();
    const at = Math.max(
      0,
      ((x - rect.left) / rect.width) * Number(canvas.dataset.duration),
    );
    return {
      kind: element.dataset.dropTrack as "audio" | "media",
      at,
      element,
    };
  };
  const clearDrop = () =>
    window.document
      .querySelectorAll(".drop-active")
      .forEach((e) => e.classList.remove("drop-active"));
  const pointerDrag = usePointerDrag(
    (payload, x, y) => {
      clearDrop();
      const target = dropTarget(x, y);
      const video = payload.kind === "media" || payload.kind === "video-clips";
      if (target && video === (target.kind === "media")) {
        target.element.classList.add("drop-active");
        if(payload.kind==="audio-clips" || payload.kind==="video-clips"){
          const spans=payload.indices.map(i=>payload.kind==="audio-clips"?{start:doc.plan!.music[i].offset,end:doc.plan!.music[i].offset+doc.plan!.music[i].duration}:doc.plan!.timeline[i]);
          const left=Math.min(...spans.map(s=>s.start)),right=Math.max(...spans.map(s=>s.end));
          setDragPreview({kind:video?"media":"audio",start:Math.max(0,left+target.at-payload.anchorTime),duration:right-left});
        }
      }
    },
    (payload: DragPayload, x, y) => {
      if (job) return;
      const target = dropTarget(x, y);
      if (!target) return;
      try {
        if (payload.kind === "media" && target.kind === "media") {
          const slot = doc.plan?.timeline.find(
            (s) => target.at >= s.start && target.at < s.end,
          );
          if (slot) assign(slot.index, payload.ids);
          else commit(placeMedia(doc, payload.ids, target.at));
          setFocusArea("timeline");
        } else if (payload.kind === "audio" && target.kind === "audio") {
          commit(addAudio(doc, payload.paths, target.at));
          setFocusArea("audio");
        } else if (payload.kind === "audio-clips" && target.kind === "audio") {
          const ids = payload.indices.map((i) => doc.project.music[i]?.id);
          const next = moveAudioClips(doc, payload.indices, target.at - payload.anchorTime);
          commit(next);
          setSelectedAudio(
            next.project.music.flatMap((t, i) =>
              ids.includes(t.id) ? [i] : [],
            ),
          );
        } else if(payload.kind==="video-clips" && target.kind==="media") {
          const ids=payload.indices.map(i=>doc.plan?.timeline[i]?.id);
          const next=moveVideoClips(doc,payload.indices,target.at-payload.anchorTime);
          commit(next);
          setSelectedSlots(next.plan?.timeline.flatMap((slot,i)=>ids.includes(slot.id)?[i]:[])??[]);
          setFocusArea("timeline");
        } else notify("请将音乐拖入音乐轨道，画面素材拖入画面轨道");
      } catch (e) {
        notify(errors(e), "error");
      }
    },
    () => {clearDrop();setDragPreview(null);},
  );
  const nativeDrop = useRef<(paths: string[], x: number, y: number) => void>(
    () => {},
  );
  nativeDrop.current = (paths, x, y) => {
    if (job) return;
    const target = dropTarget(x, y);
    void importPaths(paths, target ?? undefined);
  };
  useEffect(() => {
    if (!native) return;
    let disposed = false,
      stop: (() => void) | undefined;
    getCurrentWindow()
      .onDragDropEvent((event) => {
        clearDrop();
        if (event.payload.type === "leave") return;
        const { x, y } = event.payload.position.toLogical(
          window.devicePixelRatio,
        );
        const target = dropTarget(x, y);
        if (event.payload.type === "drop")
          nativeDrop.current(event.payload.paths, x, y);
        else target?.element.classList.add("drop-active");
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch((e) => notify(errors(e), "error"));
    return () => {
      disposed = true;
      stop?.();
      clearDrop();
    };
  }, []);
  const loadDemo = async () => {
    try {
      if (!native) {
        replace(browserDemo());
        notify(
          "已载入浏览器演示。分析结果为固定示例；桌面版会实际运行本地引擎。",
        );
        return;
      }
      const result = (await task({ kind: "demo" }, "创建演示工程")) as {
        project: Project;
        plan: Plan;
        assets: AssetInfo[];
      };
      replace({
        format: "frameflow",
        version: 1,
        name: "第一次律动 · 演示工程",
        ...result,
      });
      notify("演示素材已生成，音乐已实际分析完成", "success");
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const analyze = async () => {
    if (!doc.project.music.length || !doc.project.media.length) {
      notify("请先添加至少一首音乐和一个画面素材");
      setLibraryTab(doc.project.music.length ? "media" : "music");
      return;
    }
    if (!native) {
      notify("浏览器演示不运行分析，请在 Tauri 桌面端使用此功能");
      return;
    }
    try {
      const project = structuredClone(doc.project);
      const old = doc.plan;
      const audioDuration = Math.max(0,...(syncDraft(doc).plan?.music.map(t=>t.offset+t.duration)??[]));
      project.beats.manual_markers = project.beats.manual_markers.filter(
        (t) => t > 0 && t < audioDuration,
      );
      project.overrides = [];
      if (old) {
        const locked = old.timeline.filter((s) => s.locked);
        const points = locked
          .flatMap((s) => [s.start, s.end])
          .filter((t) => t > 0 && t < audioDuration);
        if (points.length) {
          project.beats.manual_markers = [
            ...new Set([...project.beats.manual_markers, ...points]),
          ].sort((a, b) => a - b);
          if (project.beats.mode === "auto") project.beats.mode = "merge";
        }
      }
      const result = (await task(
        { kind: "analyze", project },
        "分析音乐 · 自动编排",
      )) as { plan: Plan };
      if (old)
        result.plan.timeline = result.plan.timeline.map((slot) => {
          const prior = old.timeline.find(
            (s) =>
              s.locked &&
              slot.start >= s.start - 1e-5 &&
              slot.end <= s.end + 1e-5,
          );
          return prior
            ? {
                ...slot,
                media_id: prior.media_id,
                source_start: prior.source_start,
                transition: prior.transition,
                locked: true,
                reason: "保留手工锁定分配",
              }
            : slot;
        });
      setHistory((h) => [...h.slice(-29), doc]);
      setFuture([]);
      setDoc(normalizeDocument({ ...doc, plan: result.plan, project }));
      setSelected(0);
      setSelectedSlots([0]);
      setTime(0);
      setDirty(true);
      setPreview(undefined);
      notify(
        `编排完成：${result.plan.timeline.length} 个片段，${result.plan.duration.toFixed(1)} 秒`,
        "success",
      );
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const selectSlot = (index: number, modifiers: SelectionModifiers = {}) => {
    if (!doc.plan) return;
    const next = selectItems(
      doc.plan.timeline.map((s) => s.index),
      selectedSlots,
      index,
      slotAnchor.current,
      modifiers,
    );
    setSelectedSlots(next);
    setSelected(next.includes(index) ? index : (next.at(-1) ?? 0));
    if (!modifiers.shiftKey) slotAnchor.current = index;
    setFocusArea("timeline");
    setInspectorTab("clip");
    if (!modifiers.ctrlKey && !modifiers.metaKey && !modifiers.shiftKey)
      seek(doc.plan.timeline[index].start);
  };
  const selectMedia = (
    id: string,
    modifiers: SelectionModifiers = {},
    order = doc.project.media.map((m) => m.id),
  ) => {
    setSelectedMedia(
      selectItems(order, selectedMedia, id, mediaAnchor.current, modifiers),
    );
    if (!modifiers.shiftKey) mediaAnchor.current = id;
    setFocusArea("library");
  };
  const assign = (index: number, value: string | string[]) => {
    if (!doc.plan) return;
    try {
      const ids = Array.isArray(value) ? value : [value];
      if (!ids.length) return;
      const indices =
        selectedSlots.includes(index) && selectedSlots.length > 1
          ? selectedSlots
          : doc.plan.timeline
              .slice(index, index + ids.length)
              .map((s) => s.index);
      let plan = doc.plan;
      indices.forEach((slotIndex, i) => {
        plan = assignMedia(plan, slotIndex, ids[i % ids.length]);
      });
      commitPlan(plan);
      setSelected(index);
      setSelectedSlots(indices);
      setInspectorTab("clip");
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const updateSlot = (values: Partial<Slot>) => {
    if (!doc.plan || !selectedSlots.length) return;
    commitPlan({
      ...doc.plan,
      timeline: doc.plan.timeline.map((s, i) =>
        selectedSlots.includes(i) ? { ...s, ...values } : s,
      ),
    });
    if (values.transition && selected < doc.plan.timeline.length - 1) {
      const slot = { ...doc.plan.timeline[selected], ...values };
      const length = transitionDuration(
        slot,
        doc.plan.timeline[selected + 1],
        doc.plan.export.fps,
      );
      const at = slot.end + length / 2;
      setTime(at);
      timeRef.current = at;
    }
  };
  const previewTransition = (index = selected) => {
    if (!doc.plan || index >= doc.plan.timeline.length - 1) return;
    const slot = doc.plan.timeline[index],
      length = transitionDuration(
        slot,
        doc.plan.timeline[index + 1],
        doc.plan.export.fps,
      );
    setPreview(undefined);
    const at = Math.max(slot.start, slot.end - 0.35);
    setTime(at);
    timeRef.current = at;
    stopPlaybackAt.current = Math.min(
      doc.plan.duration,
      slot.end + length + 0.35,
    );
    setPlaying(true);
    setContextMenu(null);
  };
  const addMarker = (position = timeRef.current) => {
    if (!doc.plan) return;
    const at = quantize(position, doc.project.export.fps);
    if (
      at <= 0 ||
      at >= doc.plan.duration ||
      markers.some((m) => m.frame === Math.round(at * doc.project.export.fps))
    ) {
      notify("请在时间线内部选择一个尚未打点的位置");
      return;
    }
    const plan = splitSlot(doc.plan, at);
    commit({
      ...doc,
      plan,
      project: {
        ...doc.project,
        beats: {
          ...doc.project.beats,
          mode: "merge",
          excluded_markers: (doc.project.beats.excluded_markers ?? []).filter(
            (t) =>
              Math.round(t * plan.export.fps) !==
              Math.round(at * plan.export.fps),
          ),
          manual_markers: [
            ...new Set([...doc.project.beats.manual_markers, at]),
          ].sort((a, b) => a - b),
        },
      },
    }, {pause:pauseOnMarker});
    const newIndex = plan.timeline.findIndex((s) => s.start === at);
    if (newIndex >= 0) {
      setSelected(newIndex);
      setSelectedSlots([newIndex]);
    }
    setSelectedMarkers([Math.round(at * plan.export.fps)]);
    setFocusArea("markers");
    notify(`已在 ${seconds(at)} 添加切点`);
  };
  const removeSelectedMarkers = (frames = selectedMarkers) => {
    if (!frames.length) return;
    commit(deleteMarkers(doc, frames));
    setSelectedMarkers([]);
  };
  const deleteMarker = (requested = selectedSlots) => {
    const frames = requested
      .filter((i) => i > 0 && doc.plan?.timeline[i])
      .map((i) =>
        Math.round(doc.plan!.timeline[i].start * doc.project.export.fps),
      );
    if (frames.length) removeSelectedMarkers(frames);
    setSelectedSlots([]);
  };
  const removeAudio = (indices = selectedAudio) => {
    if (!indices.length) return;
    commit(deleteAudio(doc, indices));
    setSelectedAudio([]);
  };
  const removeFocused = () => {
    if (focusArea === "markers") removeSelectedMarkers();
    else if (focusArea === "audio") removeAudio();
    else {commit(deleteVideoClips(doc,selectedSlots));setSelectedSlots([]);}
  };
  const selectAudio = (index: number, modifiers: SelectionModifiers = {}) => {
    setSelectedAudio(
      selectItems(
        doc.project.music.map((_, i) => i),
        selectedAudio,
        index,
        audioAnchor.current,
        modifiers,
      ),
    );
    if (!modifiers.shiftKey) audioAnchor.current = index;
    setFocusArea("audio");
    setLibraryTab("music");
  };
  const selectMarker = (frame: number, modifiers: SelectionModifiers = {}) => {
    setSelectedMarkers(
      selectItems(
        markers.map((m) => m.frame),
        selectedMarkers,
        frame,
        markerAnchor.current,
        modifiers,
      ),
    );
    if (!modifiers.shiftKey) markerAnchor.current = frame;
    setFocusArea("markers");
    setPlaying(false);
    seek(frame / doc.project.export.fps);
  };
  const moveMarker = (index: number, at: number) => {
    if (!doc.plan) return;
    const old = doc.plan.timeline[index].start;
    const plan = moveBoundary(doc.plan, index, at);
    commit({
      ...doc,
      plan,
      project: {
        ...doc.project,
        beats: {
          ...doc.project.beats,
          mode: "merge",
          manual_markers: [
            ...new Set([
              ...doc.project.beats.manual_markers.filter(
                (t) => Math.abs(t - old) > 0.01,
              ),
              plan.timeline[index].start,
            ]),
          ].sort((a, b) => a - b),
        },
      },
    });
  };
  const updateExport = (settings: ExportSettings) => {
    let plan = doc.plan ? { ...doc.plan, export: settings } : null;
    if (plan && settings.fps !== plan.timebase.fps && settings.fps > 0) {
      const timeline = plan.timeline
        .map((s) => ({
          ...s,
          start: quantize(s.start, settings.fps),
          end: quantize(s.end, settings.fps),
        }))
        .filter((s) => s.end > s.start)
        .map((s, i) => ({ ...s, index: i, duration: s.end - s.start }));
      plan = {
        ...plan,
        timeline,
        duration: timeline.at(-1)?.end ?? 0,
        timebase: { ...plan.timebase, fps: settings.fps },
      };
    }
    commit({ ...doc, plan, project: { ...doc.project, export: settings } });
  };
  const generatePreview = async () => {
    if (!doc.plan) return;
    try {
      const result = (await task(
        {
          kind: "render",
          plan: { ...doc.plan, export: doc.project.export },
          preview: true,
        },
        "生成精确预览",
      )) as { path: string };
      setPreview(result.path);
      setTime(0);
      notify("精确预览已生成，包含实际转场和背景音乐", "success");
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const exportVideo = async () => {
    if (!doc.plan) return;
    try {
      const output = await chooseOutput(doc.project.export.container);
      if (!output) return;
      setShowExport(false);
      const result = (await task(
        {
          kind: "render",
          plan: { ...doc.plan, export: doc.project.export },
          output,
        },
        "导出视频",
      )) as { path: string; actual_mib: number; duration: number };
      setExportResult(result);
      notify("视频导出完成", "success");
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const save = async () => {
    try {
      const path = await saveDocument(doc, filePath);
      if (path) {
        setFilePath(path);
        setDirty(false);
        notify("工程已保存", "success");
      }
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  const open = async () => {
    try {
      const value = await openDocument();
      if (value) {
        replace(value, value.file_path);
        notify("工程已打开", "success");
      }
    } catch (e) {
      notify(errors(e), "error");
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const input =
        e.target instanceof HTMLElement &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) ||
          e.target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!job) void save();
        return;
      }
      if (input || job) return;
      if (contextMenu || confirmAction || showHelp || showExport) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        if (focusArea === "library")
          setSelectedMedia(doc.project.media.map((m) => m.id));
        else if (focusArea === "markers")
          setSelectedMarkers(markers.map((m) => m.frame));
        else if (focusArea === "audio")
          setSelectedAudio(doc.project.music.map((_, i) => i));
        else setSelectedSlots(doc.plan?.timeline.map((s) => s.index) ?? []);
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      }
      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        addMarker();
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (focusArea === "library") {
          if (selectedMedia.length) removeMedia(selectedMedia);
        } else removeFocused();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const removeMedia = (value: string | string[]) => {
    const ids = Array.isArray(value) ? value : [value];
    const project = {
      ...doc.project,
      media: doc.project.media.filter((m) => !ids.includes(m.id)),
      overrides: doc.project.overrides.filter((o) => !ids.includes(o.media_id)),
    };
    commit(syncDraft({ ...doc, project }));
    setSelectedMedia(selectedMedia.filter((id) => !ids.includes(id)));
    setTime(0);
    notify(`已从工程移除 ${ids.length} 个素材，原文件未删除`);
  };
  const removeMusic = (index: number) => removeAudio([index]);
  const updateTrack = (index: number, key: "start" | "end", value: number) => {
    if (Number.isFinite(value)) commit(trimAudio(doc, index, key, value));
  };
  const showMenu = (
    event: React.MouseEvent,
    title: string,
    items: MenuItem[],
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (job) return;
    setPlaying(false);
    setContextMenu({ x: event.clientX, y: event.clientY, title, items });
  };
  const patchSelection = (indices: number[], values: Partial<Slot>) => {
    if (!doc.plan) return;
    commitPlan({
      ...doc.plan,
      timeline: doc.plan.timeline.map((s) =>
        indices.includes(s.index) ? { ...s, ...values } : s,
      ),
    });
  };
  const fillSelection = (indices: number[], ids: string[]) => {
    if (!doc.plan || !ids.length) return;
    let plan = doc.plan;
    indices.forEach((index, i) => {
      plan = assignMedia(plan, index, ids[i % ids.length]);
    });
    commitPlan(plan);
  };
  const timelineMenu = (
    event: React.MouseEvent,
    index: number | null,
    at: number,
  ) => {
    const indices =
      index === null ? selectedSlots : contextSelection(selectedSlots, index);
    if (index !== null) {
      setSelectedSlots(indices);
      setSelected(index);
      setInspectorTab("clip");
    }
    setFocusArea("timeline");
    const primary = index ?? indices[0] ?? 0;
    showMenu(
      event,
      indices.length ? `画面片段 · 已选 ${indices.length} 个片段` : "时间线",
      [
        {label:"删除所选画面片段（保留空白）",action:()=>{commit(deleteVideoClips(doc,indices));setSelectedSlots([]);},disabled:!indices.length,danger:true,shortcut:"Delete"},
        {label:"移动所选片段到播放头",action:()=>commit(moveVideoClips(doc,indices,time-Math.min(...indices.map(i=>doc.plan!.timeline[i].start)))),disabled:!indices.length},
        {label:"复制所选片段到播放头",action:()=>commit(duplicateVideoClips(doc,indices,time)),disabled:!indices.length},
        {
          label: "从这里播放",
          action: () => {
            seek(at);
            stopPlaybackAt.current = null;
            setPlaying(true);
          },
          disabled: !doc.plan,
        },
        {
          label: "预览此转场",
          action: () => previewTransition(primary),
          disabled: !doc.plan || primary >= doc.plan.timeline.length - 1,
        },
        {
          label: "在此添加切点",
          action: () => addMarker(at),
          disabled: !doc.plan,
          shortcut: "M",
        },
        {
          label: "锁定所选素材分配",
          action: () => patchSelection(indices, { locked: true }),
          disabled: !indices.length,
        },
        {
          label: "解锁所选素材分配",
          action: () => patchSelection(indices, { locked: false }),
          disabled: !indices.length,
        },
        {
          label: "用素材库选中素材依次替换",
          action: () => fillSelection(indices, selectedMedia),
          disabled: !indices.length || !selectedMedia.length,
        },
        {
          label: "移除所选转场",
          action: () =>
            patchSelection(indices, {
              transition: { name: "cut", duration: 0 },
            }),
          disabled: !indices.length,
        },
        {
          label: "移除所选切点并合并",
          action: () => deleteMarker(indices),
          disabled: !indices.some((i) => i > 0),
        },
        {
          label: "全选片段",
          action: () =>
            setSelectedSlots(doc.plan?.timeline.map((s) => s.index) ?? []),
          disabled: !doc.plan,
          shortcut: "Ctrl/⌘ A",
        },
        { label: "取消选择", action: () => setSelectedSlots([]) },
      ],
    );
  };
  const audioMenu = (
    event: React.MouseEvent,
    index: number | null,
    at: number,
  ) => {
    const indices =
      index === null ? selectedAudio : contextSelection(selectedAudio, index);
    setSelectedAudio(indices);
    setFocusArea("audio");
    showMenu(event, "音乐轨道 · 已选 " + indices.length + " 段", [
      {label:"移动所选音乐到播放头",action:()=>commit(moveAudioClips(doc,indices,time-Math.min(...indices.map(i=>doc.plan!.music[i].offset)))),disabled:!indices.length},
      {
        label: "从这里播放",
        action: () => {
          seek(at);
          stopPlaybackAt.current = null;
          setPlaying(true);
        },
        disabled: !doc.plan?.music.length,
      },
      {
        label: "在此分割音乐",
        action: () => commit(splitAudio(doc, at)),
        disabled: !doc.plan?.music.some(
          (t) => at > t.offset && at < t.offset + t.duration,
        ),
      },
      {
        label: "调整所选音乐入点 / 出点",
        action: () => setLibraryTab("music"),
        disabled: !indices.length,
      },
      {
        label: "删除所选音乐片段",
        action: () => removeAudio(indices),
        disabled: !indices.length,
        danger: true,
        shortcut: "Delete",
      },
      {
        label: "全选音乐片段",
        action: () => setSelectedAudio(doc.project.music.map((_, i) => i)),
        shortcut: "Ctrl/⌘ A",
      },
      { label: "取消选择", action: () => setSelectedAudio([]) },
    ]);
  };
  const markerMenu = (
    event: React.MouseEvent,
    frame: number | null,
    at: number,
  ) => {
    const frames =
      frame === null
        ? selectedMarkers
        : contextSelection(selectedMarkers, frame);
    setSelectedMarkers(frames);
    setFocusArea("markers");
    showMenu(event, "打点轨道 · 已选 " + frames.length + " 个", [
      {label:"定位到所选打点",action:()=>seek(frames[0]/doc.project.export.fps),disabled:!frames.length},
      {label:"移动所选打点到播放头",action:()=>{commit(moveMarkers(doc,frames,time));setSelectedMarkers([]);},disabled:!frames.length},
      {
        label: "在此添加打点",
        action: () => addMarker(at),
        disabled: !doc.plan,
      },
      {
        label: "删除所选打点",
        action: () => removeSelectedMarkers(frames),
        disabled: !frames.length,
        danger: true,
        shortcut: "Delete",
      },
      {
        label: "全选打点",
        action: () => setSelectedMarkers(markers.map((m) => m.frame)),
        shortcut: "Ctrl/⌘ A",
      },
      { label: "取消选择", action: () => setSelectedMarkers([]) },
    ]);
  };
  const libraryMenu = (
    event: React.MouseEvent,
    id: string | null,
    order: string[],
  ) => {
    if (libraryTab === "music") {
      showMenu(event, "音乐轨道", [
        {
          label: "导入音乐",
          action: () => {
            void importFiles("audio");
          },
        },
        {
          label: "按当前音乐自动编排",
          action: () => {
            void analyze();
          },
          disabled: !doc.project.music.length || !doc.project.media.length,
        },
      ]);
      return;
    }
    const ids =
      id === null ? selectedMedia : contextSelection(selectedMedia, id);
    setSelectedMedia(ids);
    setFocusArea("library");
    showMenu(event, `素材库 · 已选 ${ids.length} 项`, [
      {label:"添加所选素材到播放头",action:()=>commit(placeMedia(doc,ids,time)),disabled:!ids.length},
      {
        label: "导入素材",
        action: () => {
          void importFiles("media");
        },
      },
      {
        label: "依次填入选中片段",
        action: () => fillSelection(selectedSlots, ids),
        disabled: !ids.length || !selectedSlots.length || !doc.plan,
      },
      {
        label: "全选当前列表",
        action: () => setSelectedMedia(order),
        disabled: !order.length,
        shortcut: "Ctrl/⌘ A",
      },
      { label: "取消选择", action: () => setSelectedMedia([]) },
      {
        label: "从工程移除所选素材",
        action: () => removeMedia(ids),
        disabled: !ids.length,
        danger: true,
        shortcut: "Delete",
      },
    ]);
  };
  const appMenu = (event: React.MouseEvent) => {
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("input,textarea,[contenteditable=true]")
    )
      return;
    showMenu(event, "FrameFlow 工程", [
      {
        label: "保存工程",
        action: () => {
          void save();
        },
        shortcut: "Ctrl/⌘ S",
      },
      { label: "打开工程", action: open },
      {
        label: "撤销编辑",
        action: undo,
        disabled: !history.length,
        shortcut: "Ctrl/⌘ Z",
      },
      { label: "重做编辑", action: redo, disabled: !future.length },
      {
        label: "生成精确预览",
        action: () => {
          void generatePreview();
        },
        disabled: !doc.plan,
      },
      {
        label: "导出视频",
        action: () => setShowExport(true),
        disabled: !doc.plan,
      },
    ]);
  };
  const routeContextMenu = (event:React.MouseEvent) => {
    const element=event.target instanceof Element?event.target:null;
    if(!element || element.closest("input,textarea,select,[contenteditable=true]"))return;
    if(element.closest('[role="menu"]')){event.preventDefault();event.stopPropagation();return;}
    const marker=element.closest<HTMLElement>("[data-marker-frame]");
    const audio=element.closest<HTMLElement>("[data-audio-index]");
    const video=element.closest<HTMLElement>("[data-slot-index]");
    const media=element.closest<HTMLElement>("[data-media-id]");
    const canvas=element.closest<HTMLElement>(".timeline-canvas");
    const rect=canvas?.getBoundingClientRect();
    const at=rect?Math.max(0,(event.clientX-rect.left)/rect.width*Number(canvas?.dataset.duration)):time;
    if(marker)return markerMenu(event,Number(marker.dataset.markerFrame),at);
    if(audio)return audioMenu(event,Number(audio.dataset.audioIndex),at);
    if(video)return timelineMenu(event,Number(video.dataset.slotIndex),at);
    if(media)return libraryMenu(event,media.dataset.mediaId!,doc.project.media.map(m=>m.id));
    const area=element.closest<HTMLElement>("[data-focus-track]")?.dataset.focusTrack;
    if(area==="markers")return markerMenu(event,null,at);
    if(area==="audio")return audioMenu(event,null,at);
    if(area==="timeline")return timelineMenu(event,null,at);
    appMenu(event);
  };
  return (
    <div className={`app ${job ? "is-busy" : ""}`} onContextMenuCapture={routeContextMenu} onPointerUpCapture={e=>{if(e.button===2)routeContextMenu(e);}}>
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">
            <AudioLines size={23} />
          </span>
          <b>
            帧律<span>FRAMEFLOW</span>
          </b>
        </div>
        <span className="header-divider" />
        <div className="project-heading">
          <input
            aria-label="作品名称"
            value={doc.name}
            onChange={(e) => commit({ ...doc, name: e.target.value })}
          />
          <span className={`save-state ${dirty ? "unsaved" : ""}`}>
            {dirty ? "未保存的修改" : filePath ? "已保存" : "新建工程"}
            <span />
          </span>
        </div>
        <div className="header-actions">
          <button
            className="quiet"
            onClick={() => replace(initial())}
            disabled={!!job}
            title="新建工程"
          >
            <FilePlus2 size={15} />
            <span>新建</span>
          </button>
          <button className="quiet" onClick={open} disabled={!!job}>
            <FolderOpen size={15} />
            <span>打开</span>
          </button>
          <button className="quiet" onClick={save} disabled={!!job}>
            <Save size={15} />
            <span>保存</span>
          </button>
          <span className="header-divider" />
          <button
            className="primary export-header"
            onClick={() => {
              setInspectorTab("export");
              setShowExport(true);
            }}
            disabled={!doc.plan || !!job}
          >
            <Download size={15} />
            导出视频
          </button>
        </div>
      </header>
      <div className="project-bar">
        <div className="toolbar-group">
          <span className="workspace-label">MV 创作工作台</span>
          <span className={`mode-pill ${native ? "" : "browser"}`}>
            <span />
            {native ? "本地项目" : "浏览器演示模式"}
          </span>
        </div>
        <div className="toolbar-group">
          <button className="text-button" onClick={loadDemo} disabled={!!job}>
            打开演示工程
          </button>
          <span className="divider" />
          <button
            className="icon-button"
            title="快捷键与说明"
            onClick={() => setShowHelp(true)}
          >
            <Info size={15} />
          </button>
        </div>
      </div>
      <nav className="project-tabs" aria-label="项目切换">
        {workspace.tabs.map((tab) => (
          <div
            key={tab.id}
            className={
              tab.id === workspace.activeId
                ? "project-tab active"
                : "project-tab"
            }
          >
            <button
              role="tab"
              aria-selected={tab.id === workspace.activeId}
              disabled={!!job}
              onClick={() => workspace.switchTab(tab.id)}
              title={tab.filePath ?? tab.doc.name}
            >
              {tab.doc.name}
              {tab.dirty ? " ·" : ""}
            </button>
            <button
              className="close-project"
              aria-label={"关闭项目 " + tab.doc.name}
              disabled={!!job}
              onClick={() => {
                const action = () => workspace.closeTab(tab.id);
                if (tab.dirty) setConfirmAction(() => action);
                else action();
              }}
            >
              <X size={12} />
            </button>
          </div>
        ))}
        <button
          className="icon-button"
          title="新建项目标签页"
          disabled={!!job}
          onClick={() => replace(initial())}
        >
          <Plus size={14} />
        </button>
        {workspace.storageError && (
          <span className="muted">草稿缓存已满，请保存工程文件</span>
        )}
      </nav>
      <main className="workspace">
        <Library
          project={doc.project}
          assets={doc.assets}
          tab={libraryTab}
          setTab={(tab) => {
            setLibraryTab(tab);
            setFocusArea(tab === "music" ? "audio" : "library");
          }}
          importFiles={importFiles}
          selectedMedia={selectedMedia}
          selectMedia={selectMedia}
          selectMany={setSelectedMedia}
          context={libraryMenu}
          focus={() =>
            setFocusArea(libraryTab === "music" ? "audio" : "library")
          }
          startDrag={pointerDrag.start}
          suppressClick={pointerDrag.consumeClick}
          selectedAudio={selectedAudio}
          selectAudio={selectAudio}
          selectAllAudio={() =>
            setSelectedAudio(doc.project.music.map((_, i) => i))
          }
          audioContext={audioMenu}
          removeMedia={removeMedia}
          removeMusic={removeMusic}
          updateTrack={updateTrack}
          demo={loadDemo}
          busy={!!job}
        />
        <section className="center-panel">
          <div className="preview-toolbar">
            <div className="toolbar-group">
              <MonitorPlay size={15} />
              <span>画面预览</span>
              <span className="subtle-badge">
                {doc.project.export.width} × {doc.project.export.height}
              </span>
            </div>
            <button
              className="quiet small"
              onClick={generatePreview}
              disabled={!doc.plan || !!job}
            >
              <Sparkles size={13} />
              {preview ? "重新渲染预览" : "生成精确预览"}
            </button>
          </div>
          <div className="preview-stage" ref={playerRef}>
            <div
              className={`preview-frame ${doc.plan ? "loaded" : ""}`}
              style={{
                aspectRatio: `${doc.project.export.width}/${doc.project.export.height}`,
              }}
            >
              {preview ? (
                <video
                  key={preview}
                  ref={videoRef}
                  src={mediaUrl(preview)}
                  playsInline
                  onEnded={() => setPlaying(false)}
                />
              ) : doc.plan ? (
                <RealtimePreview
                  plan={doc.plan}
                  time={time}
                  playing={playing}
                />
              ) : (
                <div className="preview-placeholder">
                  <span className="placeholder-orbit">
                    <AudioLines size={34} />
                  </span>
                  <h2>让音乐，有画面。</h2>
                  <p>
                    选一段旋律，放入你的灵感
                    <br />
                    剩下的，交给节奏。
                  </p>
                  <button
                    className="outline-button"
                    onClick={() => importFiles("audio")}
                  >
                    <Plus size={14} />
                    添加第一首音乐
                  </button>
                </div>
              )}
            </div>
            <span className="preview-mode">
              {exact
                ? "精确预览 · 含实际转场"
                : doc.plan
                  ? "实时预览 · 暂停与拖动按时间线取帧"
                  : "YOUR MUSIC. YOUR STORY."}
            </span>
          </div>
          <div className="player-controls">
            <span className="time-readout">
              <b>{seconds(time)}</b>
              <span>/ {seconds(duration)}</span>
            </span>
            <div className="playback-buttons">
              <button
                className="icon-button"
                title="回到开始"
                onClick={() => seek(0)}
              >
                <SkipBack size={16} />
              </button>
              <button
                className="play-button"
                aria-label={playing ? "暂停" : "播放"}
                onClick={togglePlay}
              >
                {playing ? (
                  <Pause size={19} fill="currentColor" />
                ) : (
                  <Play size={19} fill="currentColor" />
                )}
              </button>
              <button
                className="icon-button"
                title="添加手工切点 M"
                onClick={() => addMarker()}
                disabled={!doc.plan}
              >
                <Flag size={16} />
              </button>
            </div>
            <div className="toolbar-group">
              <Volume2 size={15} className="muted" />
              <span className="small muted">{doc.project.export.fps} fps</span>
              <button
                className="icon-button"
                title="全屏预览"
                onClick={() =>
                  playerRef.current
                    ?.requestFullscreen()
                    .catch(() => notify("当前窗口不支持全屏预览"))
                }
              >
                <Expand size={15} />
              </button>
            </div>
          </div>
          <div className="arrange-bar">
            <div>
              <span className="sparkle-tile">
                <WandSparkles size={17} />
              </span>
              <span>
                <b>让画面自然合拍</b>
                <small>
                  {doc.plan
                    ? `${doc.plan.music.length} 段音乐 · ${doc.plan.timeline.length} 个片段 · 可随时手工调整`
                    : "分析音乐节拍，为每个时间段安排合适素材"}
                </small>
              </span>
            </div>
            <button
              className="arrange-button"
              onClick={analyze}
              disabled={!!job}
            >
              <WandSparkles size={15} />
              {doc.plan ? "重新编排" : "自动编排"}
              <ChevronRight size={14} />
            </button>
          </div>
        </section>
        <Inspector
          project={doc.project}
          plan={doc.plan}
          selected={Math.min(selected, (doc.plan?.timeline.length ?? 1) - 1)}
          selectionCount={selectedSlots.length}
          previewTransition={() => previewTransition()}
          tab={inspectorTab}
          setTab={setInspectorTab}
          updateProject={(project) => commit({ ...doc, project })}
          updateSlot={updateSlot}
          assign={assign}
          updateExport={updateExport}
          exportVideo={() => setShowExport(true)}
          analyze={analyze}
          busy={!!job}
        />
        <Timeline
          plan={doc.plan}
          assets={doc.assets}
          time={time}
          selected={selected}
          selectedSlots={selectedSlots}
          selectMany={(indices) => {
            setSelectedSlots(indices);
            if (indices.length) setSelected(indices[0]);
          }}
          context={timelineMenu}
          focus={setFocusArea}
          focusArea={focusArea}
          selectedAudio={selectedAudio}
          selectedMarkers={selectedMarkers}
          selectAudio={selectAudio}
          selectMarker={selectMarker}
          selectAudioMany={setSelectedAudio}
          selectMarkerMany={setSelectedMarkers}
          audioContext={audioMenu}
          markerContext={markerMenu}
          startDrag={pointerDrag.start}
          suppressClick={pointerDrag.consumeClick}
          scrubStart={() => {
            setPlaying(false);
            stopPlaybackAt.current = null;
            setContextMenu(null);
          }}
          zoom={zoom}
          setZoom={setZoom}
          seek={seek}
          select={selectSlot}
          assign={assign}
          move={moveMarker}
          add={() => addMarker()}
          remove={removeFocused}
          undo={undo}
          redo={redo}
          canUndo={history.length > 0}
          canRedo={future.length > 0}
          pauseOnMarker={pauseOnMarker}
          setPauseOnMarker={setPauseOnMarker}
          dragPreview={dragPreview}
          markers={markers}
        />
      </main>
      {contextMenu && (
        <ContextMenu menu={contextMenu} close={() => setContextMenu(null)} />
      )}
      <footer className="status-bar">
        <span>
          <span className={`status-dot ${engine.available ? "" : "amber"}`} />
          {native
            ? engine.available
              ? "本地引擎就绪"
              : engine.error
            : "浏览器模式：可体验编辑，分析与导出请使用桌面端"}
        </span>
        <span>
          {doc.project.media.length} 个素材
          <span className="divider" />
          {doc.plan ? `${doc.plan.duration.toFixed(2)} 秒` : "尚未编排"}
          <span className="divider" />
          Tauri · Rust
        </span>
      </footer>
      {currentAudio && (
        <audio
          ref={audioRef}
          src={mediaUrl(currentAudio.preview ?? currentAudio.path)}
          preload="auto"
        />
      )}
      {notice && (
        <div role="status" className={`toast ${notice.type}`}>
          <Info size={16} />
          <span>{notice.text}</span>
          <button title="关闭通知" onClick={() => setNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      {job && (
        <div className="job-card" role="status">
          <div className="job-heading">
            <LoaderCircle size={19} className="spin" />
            <b>{job.title}</b>
            <button
              className="quiet small"
              disabled={!job.id}
              onClick={() =>
                cancelJob(job.id).catch((e) => notify(errors(e), "error"))
              }
            >
              取消任务
            </button>
          </div>
          <p>{job.message}</p>
          <div
            className={`job-progress ${job.progress === undefined ? "indeterminate" : ""}`}
          >
            <span
              style={{
                width:
                  job.progress === undefined ? "35%" : `${job.progress * 100}%`,
              }}
            />
          </div>
          <small>正在本机处理，素材不会上传。</small>
        </div>
      )}
      {showExport && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowExport(false);
          }}
        >
          <section className="modal">
            <div className="modal-header">
              <span className="modal-icon">
                <Download size={22} />
              </span>
              <button
                className="icon-button"
                title="关闭导出"
                onClick={() => setShowExport(false)}
              >
                <X size={19} />
              </button>
            </div>
            <h2>作品准备好出发了</h2>
            <p className="muted">确认导出参数，选择本地保存位置。</p>
            <div className="export-summary">
              <span>
                画面规格
                <b>
                  {doc.project.export.width} × {doc.project.export.height} ·{" "}
                  {doc.project.export.fps} fps
                </b>
              </span>
              <span>
                文件格式
                <b>
                  {doc.project.export.container.toUpperCase()} /{" "}
                  {doc.project.export.codec.toUpperCase()}
                </b>
              </span>
              <span>
                时长<b>{seconds(duration)}</b>
              </span>
              <span>
                预估大小
                <b>
                  约 {estimateMiB(duration, doc.project.export).toFixed(1)} MiB
                </b>
              </span>
            </div>
            <p className="help-text">
              采用目标码率编码，实际大小会有所不同。可在右侧「导出」面板自定义参数。
            </p>
            <div className="modal-actions">
              <button
                className="outline-button"
                onClick={() => {
                  setShowExport(false);
                  setInspectorTab("export");
                }}
              >
                调整参数
              </button>
              <button
                className="primary"
                onClick={exportVideo}
                disabled={!!job}
              >
                <Download size={15} />
                选择位置并导出
              </button>
            </div>
          </section>
        </div>
      )}
      {exportResult && (
        <div className="modal-backdrop">
          <section className="modal">
            <span className="modal-icon">
              <Download size={22} />
            </span>
            <h2>视频已导出</h2>
            <p className="muted">
              {exportResult.duration.toFixed(2)} 秒 ·{" "}
              {exportResult.actual_mib.toFixed(2)} MiB
            </p>
            <p className="file-path">{exportResult.path}</p>
            <div className="modal-actions">
              <button
                className="primary"
                onClick={() => {
                  setPreview(exportResult.path);
                  setTime(0);
                  setExportResult(null);
                }}
              >
                在编辑器中预览
              </button>
              <button
                className="outline-button"
                onClick={() => setExportResult(null)}
              >
                完成
              </button>
            </div>
          </section>
        </div>
      )}
      {confirmAction && (
        <div className="modal-backdrop">
          <section className="modal">
            <h2>保留当前作品？</h2>
            <p className="muted">
              此操作会关闭尚未保存的项目。请先保存需要保留的修改，或放弃修改后继续。
            </p>
            <div className="modal-actions">
              <button
                className="outline-button"
                onClick={() => setConfirmAction(null)}
              >
                继续编辑
              </button>
              <button
                className="primary"
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  action();
                }}
              >
                放弃修改并继续
              </button>
            </div>
          </section>
        </div>
      )}
      {showHelp && (
        <div className="modal-backdrop">
          <section className="modal">
            <div className="modal-header">
              <h2>把灵感剪进节奏</h2>
              <button
                className="icon-button"
                title="关闭说明"
                onClick={() => setShowHelp(false)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="muted">
              导入音乐和素材 → 自动编排 → 拖放与打点微调 → 精确预览 → 导出。
            </p>
            <div className="shortcut-list">
              {[
                ["Space", "播放 / 暂停"],
                ["M", "在播放头添加切点"],
                ["Delete / Backspace", "删除当前轨道所选片段或打点"],
                ["Ctrl / ⌘ + A", "全选当前轨道"],
                ["Ctrl / ⌘ + 滚轮", "以鼠标位置缩放时间线"],
                ["Ctrl / ⌘ + Z", "撤销"],
                ["Ctrl / ⌘ + Shift + Z", "重做"],
                ["Ctrl / ⌘ + S", "保存工程"],
              ].map(([key, label]) => (
                <div key={key}>
                  <span>{label}</span>
                  <kbd>{key}</kbd>
                </div>
              ))}
            </div>
            <p className="help-text">
              剪辑预览用于查看素材顺序。精确预览会实际渲染转场；视频格式无法在系统
              WebView 播放时，也可以通过精确预览观看。
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
