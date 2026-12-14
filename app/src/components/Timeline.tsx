import {
  Flag,
  LockKeyhole,
  Magnet,
  Minus,
  Music2,
  Plus,
  Scissors,
  Undo2,
  Redo2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AssetInfo, Plan, TimelineMarker, TrackFocus } from "../types";
import type { StartDrag } from "../usePointerDrag";
import { wheelZoom } from "../timeline-editing";
import { basename, seconds } from "../editor";
import { mediaUrl } from "../bridge";
import type { SelectionModifiers } from "../selection";

interface Props {
  pauseOnMarker:boolean;
  setPauseOnMarker:(value:boolean)=>void;
  dragPreview:{kind:"media"|"audio";start:number;duration:number}|null;
  plan: Plan | null;
  assets: AssetInfo[];
  time: number;
  selected: number;
  selectedSlots: number[];
  selectMany: (indices: number[]) => void;
  context: (event: React.MouseEvent, index: number | null, at: number) => void;
  focus: (area: TrackFocus) => void;
  focusArea: TrackFocus;
  selectedAudio: number[];
  selectedMarkers: number[];
  selectAudio: (index: number, modifiers?: SelectionModifiers) => void;
  selectMarker: (frame: number, modifiers?: SelectionModifiers) => void;
  selectAudioMany: (indices: number[]) => void;
  selectMarkerMany: (frames: number[]) => void;
  audioContext: (
    event: React.MouseEvent,
    index: number | null,
    at: number,
  ) => void;
  markerContext: (
    event: React.MouseEvent,
    frame: number | null,
    at: number,
  ) => void;
  startDrag: StartDrag;
  suppressClick: () => boolean;
  scrubStart: () => void;
  zoom: number;
  setZoom: (n: number) => void;
  seek: (n: number) => void;
  select: (n: number, modifiers?: SelectionModifiers) => void;
  assign: (i: number, id: string | string[]) => void;
  move: (i: number, at: number, finish: boolean) => void;
  add: () => void;
  remove: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  markers: TimelineMarker[];
}
export default function Timeline(p: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const zoomAnchor = useRef<{ ratio: number; x: number } | null>(null);
  const latest = useRef(p);
  latest.current = p;
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = canvas.current?.getBoundingClientRect(),
        viewport = scroll.current?.getBoundingClientRect();
      if (box && viewport) {
        const x = Math.max(
          viewport.left,
          Math.min(viewport.right, event.clientX),
        );
        zoomAnchor.current = {
          ratio: (x - box.left) / box.width,
          x: x - viewport.left,
        };
      }
      const effective = box
        ? box.width / Number(canvas.current?.dataset.duration)
        : latest.current.zoom;
      latest.current.setZoom(
        wheelZoom(
          effective,
          event.deltaY *
            (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 300 : 1),
        ),
      );
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  useLayoutEffect(() => {
    if (zoomAnchor.current && scroll.current && canvas.current) {
      scroll.current.scrollLeft =
        zoomAnchor.current.ratio *
          canvas.current.getBoundingClientRect().width -
        zoomAnchor.current.x;
      zoomAnchor.current = null;
    }
  }, [p.zoom]);
  const [marquee, setMarquee] = useState<{
    left: number;
    width: number;
  } | null>(null);
  const marqueeStart = useRef<{
    x: number;
    time: number;
    additive: boolean;
    base: number[];
  } | null>(null);
  const duration = Math.max(12, (p.plan?.duration ?? 0) + 3);
  const width = duration * p.zoom;
  const at = (x: number) =>
    Math.max(
      0,
      Math.min(
        duration,
        ((x - (canvas.current?.getBoundingClientRect().left ?? 0)) /
          (canvas.current?.getBoundingClientRect().width ?? width)) *
          duration,
      ),
    );
  const scrub = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      p.scrubStart();
      p.seek(at(event.clientX));
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        p.seek(at(event.clientX));
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        p.seek(at(event.clientX));
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
  };
  const [trackMarquee, setTrackMarquee] = useState<{
    area: "audio" | "markers";
    left: number;
    width: number;
  } | null>(null);
  const trackStart = useRef<{ time: number; x: number; base: number[] } | null>(
    null,
  );
  const rangeSelect = (area: "audio" | "markers") => ({
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      p.focus(area);
      if (
        event.button !== 0 ||
        (event.target !== event.currentTarget && !event.altKey)
      )
        return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const x =
        event.clientX - (canvas.current?.getBoundingClientRect().left ?? 0);
      trackStart.current = {
        time: at(event.clientX),
        x,
        base:
          event.ctrlKey || event.metaKey
            ? area === "audio"
              ? p.selectedAudio
              : p.selectedMarkers
            : [],
      };
      setTrackMarquee({ area, left: x, width: 0 });
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      const start = trackStart.current;
      if (!start || !event.currentTarget.hasPointerCapture(event.pointerId))
        return;
      const x =
          event.clientX - (canvas.current?.getBoundingClientRect().left ?? 0),
        position = at(event.clientX);
      setTrackMarquee({
        area,
        left: Math.min(x, start.x),
        width: Math.abs(x - start.x),
      });
      const left = Math.min(start.time, position),
        right = Math.max(start.time, position);
      const hits =
        area === "audio"
          ? (p.plan?.music.flatMap((t, i) =>
              t.offset < right && t.offset + t.duration > left ? [i] : [],
            ) ?? [])
          : p.markers
              .filter((m) => m.time >= left && m.time <= right)
              .map((m) => m.frame);
      (area === "audio" ? p.selectAudioMany : p.selectMarkerMany)(
        [...new Set([...start.base, ...hits])].sort((a, b) => a - b),
      );
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!trackStart.current) return;
      if (
        Math.abs(
          event.clientX -
            (canvas.current?.getBoundingClientRect().left ?? 0) -
            trackStart.current.x,
        ) < 3
      )
        (area === "audio" ? p.selectAudioMany : p.selectMarkerMany)(
          trackStart.current.base,
        );
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
      trackStart.current = null;
      setTrackMarquee(null);
    },
    onPointerCancel: () => {
      trackStart.current = null;
      setTrackMarquee(null);
    },
  });
  const startDrag = (event: React.PointerEvent, index: number) => {
    event.stopPropagation();
    event.preventDefault();
    let time = at(event.clientX);
    const line = document.createElement("div");
    line.className = "boundary-ghost";
    canvas.current?.appendChild(line);
    const move = (e: PointerEvent) => {
      time = at(e.clientX);
      line.style.left = `${(time / duration) * (canvas.current?.getBoundingClientRect().width ?? width)}px`;
    };
    const up = () => {
      line.remove();
      p.move(index, time, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };
  return (
    <section
      className="timeline-panel"
      ref={panel}
      tabIndex={-1}
      aria-label="时间线编辑器"
      onPointerDownCapture={(e) => {
        const area = (e.target as HTMLElement).closest<HTMLElement>(
          "[data-focus-track]",
        )?.dataset.focusTrack as TrackFocus | undefined;
        if (area) {
          p.focus(area);
          panel.current?.focus({ preventScroll: true });
        }
      }}
      onContextMenu={(e) => p.context(e, null, at(e.clientX))}
    >
      <div className="timeline-toolbar">
        <div className="toolbar-group">
          <span className="panel-title">时间线</span>
          <span className="muted small">
            {p.plan
              ? `${p.plan.timeline.length} 个片段${p.selectedSlots.length > 1 ? ` · 已选 ${p.selectedSlots.length}` : ""}`
              : "等待编排"}
          </span>
          <span className="divider" />
          <button
            className="icon-button"
            title="撤销 Ctrl+Z"
            disabled={!p.canUndo}
            onClick={p.undo}
          >
            <Undo2 size={16} />
          </button>
          <button
            className="icon-button"
            title="重做 Ctrl+Shift+Z"
            disabled={!p.canRedo}
            onClick={p.redo}
          >
            <Redo2 size={16} />
          </button>
          <button
            className="icon-button"
            title="在播放头添加切点 M"
            disabled={!p.plan}
            onClick={p.add}
          >
            <Scissors size={16} />
          </button>
          <button
            className="icon-button"
            title="删除当前轨道所选项 Delete"
            disabled={
              !p.plan ||
              (p.focusArea === "audio"
                ? !p.selectedAudio.length
                : p.focusArea === "markers"
                  ? !p.selectedMarkers.length
                  : !p.selectedSlots.length)
            }
            onClick={p.remove}
          >
            <Minus size={16} />
          </button>
        </div>
        <div className="toolbar-group">
          <label className="marker-playback-option"><input type="checkbox" checked={p.pauseOnMarker} onChange={e=>p.setPauseOnMarker(e.target.checked)}/>打点时暂停</label>
          <span className="snap-label">
            <Magnet size={13} />
            整帧吸附
          </span>
          <span className="divider" />
          <button
            className="icon-button"
            title="缩小时间线"
            onClick={() =>
              p.setZoom(
                wheelZoom(
                  (canvas.current?.getBoundingClientRect().width ?? width) /
                    duration,
                  100,
                ),
              )
            }
          >
            <Minus size={14} />
          </button>
          <input
            aria-label="时间线缩放"
            className="zoom-range"
            type="range"
            min="12"
            max="400"
            value={p.zoom}
            onChange={(e) => p.setZoom(+e.target.value)}
          />
          <button
            className="icon-button"
            title="放大时间线"
            onClick={() =>
              p.setZoom(
                wheelZoom(
                  (canvas.current?.getBoundingClientRect().width ?? width) /
                    duration,
                  -100,
                ),
              )
            }
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
      <div className="tracks-layout">
        <div className="track-labels">
          <div className="ruler-label">轨道</div>
          <div
            className="track-label video-label"
            data-focus-track="timeline"
            onClick={() => p.focus("timeline")}
          >
            <span className="track-dot" />
            画面<span className="muted">V1</span>
          </div>
          <div
            className="track-label audio-label"
            data-focus-track="audio"
            onClick={() => p.focus("audio")}
          >
            <Music2 size={14} />
            音乐<span className="muted">A1</span>
          </div>
          <div
            className="marker-label"
            data-focus-track="markers"
            onClick={() => p.focus("markers")}
          >
            <Flag size={12} />
            打点
          </div>
        </div>
        <div className="timeline-scroll" ref={scroll}>
          <div
            className="timeline-canvas"
            ref={canvas}
            data-duration={duration}
            style={{ width }}
          >
            <div className="time-ruler" {...scrub}>
              {Array.from({ length: Math.ceil(duration) + 1 }, (_, i) => (
                <span
                  key={i}
                  className={i % 2 === 0 ? "major-tick" : "minor-tick"}
                  style={{ left: `${(i / duration) * 100}%` }}
                >
                  {i % 2 === 0
                    ? `${Math.floor(i / 60)
                        .toString()
                        .padStart(
                          2,
                          "0",
                        )}:${(i % 60).toString().padStart(2, "0")}`
                    : ""}
                </span>
              ))}
            </div>
            <div
              className="video-track"
              data-drop-track="media"
              data-focus-track="timeline"
              onPointerDown={(event) => {
                if (
                  event.button !== 0 ||
                  (event.target !== event.currentTarget && !event.altKey)
                )
                  return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                const x =
                  event.clientX -
                  (canvas.current?.getBoundingClientRect().left ?? 0);
                marqueeStart.current = {
                  x,
                  time: at(event.clientX),
                  additive: event.ctrlKey || event.metaKey,
                  base: p.selectedSlots,
                };
                setMarquee({ left: x, width: 0 });
              }}
              onPointerMove={(event) => {
                const start = marqueeStart.current;
                if (
                  !start ||
                  !event.currentTarget.hasPointerCapture(event.pointerId)
                )
                  return;
                const x =
                    event.clientX -
                    (canvas.current?.getBoundingClientRect().left ?? 0),
                  position = at(event.clientX);
                setMarquee({
                  left: Math.min(x, start.x),
                  width: Math.abs(x - start.x),
                });
                const indices =
                  p.plan?.timeline
                    .filter(
                      (s) =>
                        s.end > Math.min(start.time, position) &&
                        s.start < Math.max(start.time, position),
                    )
                    .map((s) => s.index) ?? [];
                p.selectMany(
                  [
                    ...new Set([
                      ...(start.additive ? start.base : []),
                      ...indices,
                    ]),
                  ].sort((a, b) => a - b),
                );
              }}
              onPointerUp={(event) => {
                if (marqueeStart.current) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  marqueeStart.current = null;
                  setMarquee(null);
                }
              }}
              onPointerCancel={() => {
                marqueeStart.current = null;
                setMarquee(null);
              }}
              onDoubleClick={(e) => {
                p.seek(at(e.clientX));
              }}
            >
              {!p.plan && (
                <div className="empty-track">
                  拖入视频、图片或 GIF，或导入后点击「自动编排」
                </div>
              )}
              {p.plan?.timeline.map((slot, index) => {
                const m = p.plan!.media.find(
                  (item) => item.id === slot.media_id,
                );
                const asset = p.assets.find((a) => a.path === m?.path);
                return (
                  <div
                    key={slot.id??slot.index}
                    data-slot-index={index}
                    role="button"
                    tabIndex={0}
                    aria-label={`片段 ${index + 1} ${m ? basename(m.path) : ""}`}
                    aria-pressed={p.selectedSlots.includes(index)}
                    className={`timeline-clip ${p.selectedSlots.includes(index) ? "selected" : ""}`}
                    style={{
                      left: `${(slot.start / duration) * 100}%`,
                      width: `${(slot.duration / duration) * 100}%`,
                    }}
                    onPointerDown={e=>{
                      if(!e.altKey && !(e.target as Element).closest(".cut-handle"))
                        p.startDrag(e,{kind:"video-clips",indices:p.selectedSlots.includes(index)?p.selectedSlots:[index],anchorTime:at(e.clientX)});
                    }}
                    onClick={(e) => {
                      if (!e.altKey && !p.suppressClick()) p.select(index, e);
                    }}
                    onContextMenu={(e) => p.context(e, index, at(e.clientX))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") p.select(index, e);
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = e.dataTransfer.getData(
                        "application/frameflow-media",
                      );
                      if (id) {
                        try {
                          p.assign(index, JSON.parse(id));
                        } catch {
                          p.assign(index, id);
                        }
                      }
                    }}
                  >
                    <div
                      className="clip-filmstrip"
                      style={{
                        backgroundImage: `url("${mediaUrl(asset?.thumbnail ?? m?.thumbnail)}")`,
                      }}
                    />
                    <div className="clip-caption">
                      <span>
                        {String(index + 1).padStart(2, "0")}{" "}
                        {m ? basename(m.path) : "素材丢失"}
                      </span>
                      {slot.locked && <LockKeyhole size={11} />}
                    </div>
                    <div className="clip-length">
                      {slot.duration.toFixed(2)}s
                    </div>
                    {index > 0 && (
                      <div
                        role="separator"
                        aria-label={`拖动切点 ${index}`}
                        className="cut-handle"
                        onPointerDown={(e) => startDrag(e, index)}
                      />
                    )}
                    {index < p.plan!.timeline.length - 1 &&
                      slot.transition.name !== "cut" && (
                        <span
                          className="transition-badge"
                          title={`${slot.transition.name} · ${slot.transition.duration}s`}
                        >
                          ⋈
                        </span>
                      )}
                  </div>
                );
              })}
              {p.dragPreview?.kind==="media" && <div className="clip-drag-preview" style={{left:p.dragPreview.start/duration*100+"%",width:p.dragPreview.duration/duration*100+"%"}}>{seconds(p.dragPreview.start)}</div>}
              {marquee && (
                <div
                  className="selection-marquee"
                  style={{
                    left: marquee.left,
                    width: marquee.width,
                    top: 0,
                    height: "100%",
                  }}
                />
              )}
            </div>
            <div
              className="audio-track"
              data-drop-track="audio"
              data-focus-track="audio"
              {...rangeSelect("audio")}
              onContextMenu={(e) => p.audioContext(e, null, at(e.clientX))}
            >
              {!p.plan?.music.length && (
                <div className="empty-track">拖入音乐文件或素材库中的音乐</div>
              )}
              {p.plan?.music.map((track, index) => (
                <div
                  key={track.id ?? index}
                  data-audio-index={index}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    "音乐片段 " + (index + 1) + " " + basename(track.path)
                  }
                  aria-pressed={p.selectedAudio.includes(index)}
                  className={
                    "audio-clip " +
                    (p.selectedAudio.includes(index) ? "selected" : "")
                  }
                  style={{
                    left: (track.offset / duration) * 100 + "%",
                    width: (track.duration / duration) * 100 + "%",
                  }}
                  onPointerDown={(e) => {
                    if (!e.altKey)
                      p.startDrag(e, {
                        kind: "audio-clips",
                        anchorTime: at(e.clientX),
                        indices: p.selectedAudio.includes(index)
                          ? p.selectedAudio
                          : [index],
                      });
                  }}
                  onClick={(e) => {
                    if (!e.altKey && !p.suppressClick())
                      p.selectAudio(index, e);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") p.selectAudio(index, e);
                  }}
                  onContextMenu={(e) => p.audioContext(e, index, at(e.clientX))}
                >
                  <span className="audio-track-title">
                    <Music2 size={11} />
                    {basename(track.path)} · {track.source_start.toFixed(1)}–
                    {track.source_end.toFixed(1)}s
                  </span>
                  <svg
                    viewBox="0 0 1000 52"
                    preserveAspectRatio="none"
                    className="waveform"
                  >
                    {track.energy.map((point, i) => (
                      <line
                        key={i}
                        x1={
                          ((point.time - track.offset) / track.duration) * 1000
                        }
                        x2={
                          ((point.time - track.offset) / track.duration) * 1000
                        }
                        y1={26 - Math.max(2, point.value * 22)}
                        y2={26 + Math.max(2, point.value * 22)}
                        stroke="currentColor"
                        strokeWidth="2"
                      />
                    ))}
                  </svg>
                </div>
              ))}
              {p.dragPreview?.kind==="audio" && <div className="clip-drag-preview" style={{left:p.dragPreview.start/duration*100+"%",width:p.dragPreview.duration/duration*100+"%"}}>{seconds(p.dragPreview.start)}</div>}
              {trackMarquee?.area === "audio" && (
                <div
                  className="selection-marquee"
                  style={{
                    left: trackMarquee.left,
                    width: trackMarquee.width,
                    top: 0,
                    height: "100%",
                  }}
                />
              )}
            </div>
            <div
              className="marker-track"
              data-focus-track="markers"
              {...rangeSelect("markers")}
              onContextMenu={(e) => p.markerContext(e, null, at(e.clientX))}
            >
              {p.markers.map((marker) => (
                <button
                  key={marker.frame}
                  data-marker-frame={marker.frame}
                  aria-label={"打点 " + seconds(marker.time)}
                  aria-pressed={p.selectedMarkers.includes(marker.frame)}
                  className={
                    "timeline-marker " +
                    marker.kind +
                    (p.selectedMarkers.includes(marker.frame)
                      ? " selected"
                      : "")
                  }
                  title={
                    (marker.kind === "beat"
                      ? "检测拍 "
                      : marker.kind === "manual"
                        ? "手工打点 "
                        : "画面切点 ") + seconds(marker.time)
                  }
                  style={{ left: (marker.time / duration) * 100 + "%" }}
                  onClick={(e) => {
                    if (!e.altKey) p.selectMarker(marker.frame, e);
                  }}
                  onPointerDown={(e) => {
                    if (!e.altKey) e.stopPropagation();
                  }}
                  onContextMenu={(e) =>
                    p.markerContext(e, marker.frame, marker.time)
                  }
                >
                  {marker.kind === "manual" ? <Flag size={11} /> : <span />}
                </button>
              ))}
              {trackMarquee?.area === "markers" && (
                <div
                  className="selection-marquee"
                  style={{
                    left: trackMarquee.left,
                    width: trackMarquee.width,
                    top: 0,
                    height: "100%",
                  }}
                />
              )}
            </div>
            <div
              className="playhead"
              role="slider"
              tabIndex={0}
              aria-label="播放头"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={p.time}
              aria-valuetext={seconds(p.time)}
              {...scrub}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  p.scrubStart();
                  p.seek(
                    p.time +
                      (e.key === "ArrowRight" ? 1 : -1) /
                        (p.plan?.export.fps ?? 30),
                  );
                }
              }}
              style={{ left: `${(p.time / duration) * 100}%` }}
            >
              <span />
            </div>
          </div>
        </div>
      </div>
      <div className="timeline-footer">
        <span>
          <span className="legend-dot green" />
          画面切点 <span className="legend-dot purple" />
          音乐节拍 <span className="legend-dot amber" />
          手工标记
        </span>
        <span>
          Ctrl/⌘ 多选 / A 全选 · Shift 连选 · 空白或 Alt 框选 · Delete 删除 ·
          Ctrl+滚轮缩放
        </span>
      </div>
    </section>
  );
}
