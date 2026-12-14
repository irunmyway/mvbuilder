import {
  ArrowDownToLine,
  AudioLines,
  Film,
  ImageIcon,
  Music2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useRef, useState } from "react";
import type { AssetInfo, Project } from "../types";
import { basename } from "../editor";
import { mediaUrl } from "../bridge";
import type { SelectionModifiers } from "../selection";

import type { StartDrag } from "../usePointerDrag";
interface Props {
  startDrag: StartDrag;
  suppressClick: () => boolean;
  selectedAudio: number[];
  selectAudio: (index: number, modifiers?: SelectionModifiers) => void;
  selectAllAudio: () => void;
  audioContext: (
    event: React.MouseEvent,
    index: number | null,
    at: number,
  ) => void;
  project: Project;
  assets: AssetInfo[];
  tab: "media" | "music";
  setTab: (v: "media" | "music") => void;
  importFiles: (kind: "audio" | "media") => void;
  selectedMedia: string[];
  selectMedia: (
    id: string,
    modifiers?: SelectionModifiers,
    order?: string[],
  ) => void;
  selectMany: (ids: string[]) => void;
  context: (
    event: React.MouseEvent,
    id: string | null,
    order: string[],
  ) => void;
  focus: () => void;
  removeMedia: (id: string) => void;
  removeMusic: (i: number) => void;
  updateTrack: (i: number, key: "start" | "end", value: number) => void;
  demo: () => void;
  busy: boolean;
}
export default function Library(p: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const grid = useRef<HTMLDivElement>(null),
    start = useRef<{ x: number; y: number; base: string[] } | null>(null);
  const [rectangle, setRectangle] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const mediums = p.project.media.filter(
    (m) =>
      basename(m.path).toLowerCase().includes(query.toLowerCase()) &&
      (filter === "all" ||
        p.assets.find((a) => a.path === m.path)?.kind === filter),
  );
  return (
    <aside
      className="library-panel"
      tabIndex={-1}
      onPointerDownCapture={(e) => {
        p.focus();
        if (!(e.target as HTMLElement).closest("input,textarea,select"))
          e.currentTarget.focus({ preventScroll: true });
      }}
      onKeyDown={(e) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "a" &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (p.tab === "music") p.selectAllAudio();
          else p.selectMany(mediums.map((m) => m.id));
        }
      }}
      onContextMenu={(e) =>
        p.context(
          e,
          null,
          mediums.map((m) => m.id),
        )
      }
    >
      <div className="library-tabs">
        <button
          className={p.tab === "media" ? "active" : ""}
          onClick={() => p.setTab("media")}
        >
          <Film size={15} />
          素材库 <span>{p.project.media.length}</span>
        </button>
        <button
          className={p.tab === "music" ? "active" : ""}
          onClick={() => p.setTab("music")}
        >
          <Music2 size={15} />
          音乐 <span>{p.project.music.length}</span>
        </button>
      </div>
      <div className="library-content">
        <button
          className="import-button"
          onClick={() => p.importFiles(p.tab === "media" ? "media" : "audio")}
          disabled={p.busy}
        >
          <Plus size={16} />
          导入{p.tab === "media" ? "素材" : "音乐"}
          <span>本地文件</span>
        </button>
        {p.tab === "media" ? (
          <>
            <div className="search-field">
              <Search size={14} />
              <input
                aria-label="搜索素材"
                placeholder="搜索素材名称…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="filter-row">
              {[
                ["all", "全部"],
                ["video", "视频"],
                ["image", "图片"],
                ["gif", "GIF"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  className={filter === id ? "active" : ""}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="selection-hint">
              {p.selectedMedia.length
                ? `已选 ${p.selectedMedia.length} 项`
                : "Ctrl/⌘ 多选 · Shift 连选 · 空白处框选"}
            </div>
            <div
              className="media-grid"
              ref={grid}
              onPointerDown={(event) => {
                if (event.button !== 0 || event.target !== event.currentTarget)
                  return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                const box = event.currentTarget.getBoundingClientRect();
                start.current = {
                  x: event.clientX - box.x,
                  y: event.clientY - box.y,
                  base: event.ctrlKey || event.metaKey ? p.selectedMedia : [],
                };
                setRectangle({
                  left: start.current.x,
                  top: start.current.y,
                  width: 0,
                  height: 0,
                });
              }}
              onPointerMove={(event) => {
                if (
                  !start.current ||
                  !event.currentTarget.hasPointerCapture(event.pointerId)
                )
                  return;
                const box = event.currentTarget.getBoundingClientRect(),
                  x = event.clientX - box.x,
                  y = event.clientY - box.y;
                const rect = {
                  left: Math.min(start.current.x, x),
                  top: Math.min(start.current.y, y),
                  width: Math.abs(start.current.x - x),
                  height: Math.abs(start.current.y - y),
                };
                setRectangle(rect);
                const hits = Array.from(
                  grid.current?.querySelectorAll<HTMLElement>(
                    "[data-media-id]",
                  ) ?? [],
                )
                  .filter((card) => {
                    const b = card.getBoundingClientRect();
                    return (
                      b.right > box.x + rect.left &&
                      b.left < box.x + rect.left + rect.width &&
                      b.bottom > box.y + rect.top &&
                      b.top < box.y + rect.top + rect.height
                    );
                  })
                  .map((card) => card.dataset.mediaId!);
                p.selectMany([...new Set([...start.current.base, ...hits])]);
              }}
              onPointerUp={(event) => {
                if (start.current) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  start.current = null;
                  setRectangle(null);
                }
              }}
              onPointerCancel={() => {
                start.current = null;
                setRectangle(null);
              }}
            >
              {mediums.map((m) => {
                const info = p.assets.find((a) => a.path === m.path);
                return (
                  <div
                    className={`media-card ${p.selectedMedia.includes(m.id) ? "selected" : ""}`}
                    data-media-id={m.id}
                    key={m.id}
                    draggable={false}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest("button")) return;
                      const ids = p.selectedMedia.includes(m.id)
                        ? mediums
                            .filter((item) => p.selectedMedia.includes(item.id))
                            .map((item) => item.id)
                        : [m.id];
                      p.startDrag(e, { kind: "media", ids });
                    }}
                    onClick={(e) => {
                      if (!p.suppressClick())
                        p.selectMedia(
                          m.id,
                          e,
                          mediums.map((item) => item.id),
                        );
                    }}
                    onContextMenu={(e) =>
                      p.context(
                        e,
                        m.id,
                        mediums.map((item) => item.id),
                      )
                    }
                    role="button"
                    tabIndex={0}
                    aria-pressed={p.selectedMedia.includes(m.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter")
                        p.selectMedia(
                          m.id,
                          e,
                          mediums.map((item) => item.id),
                        );
                    }}
                    aria-label={`选择素材 ${basename(m.path)}`}
                  >
                    <div className="media-thumb">
                      {info?.thumbnail ? (
                        <img
                          src={mediaUrl(info.thumbnail)}
                          alt=""
                          draggable={false}
                        />
                      ) : (
                        <ImageIcon size={24} />
                      )}
                      <span className="media-kind">
                        {info?.kind === "gif"
                          ? "GIF"
                          : info?.kind === "video"
                            ? "视频"
                            : "图片"}
                      </span>
                      {info?.duration != null && (
                        <span className="media-duration">
                          {info.duration.toFixed(1)}s
                        </span>
                      )}
                      <button
                        className="remove-asset"
                        title="移除素材"
                        onClick={(e) => {
                          e.stopPropagation();
                          p.removeMedia(m.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="media-name">{basename(m.path)}</div>
                    <div className="media-meta">
                      {info?.width ?? "—"} × {info?.height ?? "—"}
                    </div>
                  </div>
                );
              })}
              {rectangle && (
                <div className="selection-marquee" style={rectangle} />
              )}
            </div>
            {!mediums.length && (
              <div className="library-empty">
                <Film size={29} />
                <h3>{query ? "没有找到素材" : "让画面跟上音乐"}</h3>
                <p>
                  添加视频、图片或 GIF
                  <br />
                  在时间线上自由组合
                </p>
                {!query && (
                  <button onClick={p.demo} className="text-button">
                    打开演示工程 →
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="music-list">
            <p className="small muted">已导入音乐 · 拖入音乐轨道可添加片段</p>
            {p.assets
              .filter((a) => a.kind === "audio")
              .map((asset) => (
                <div
                  key={asset.path}
                  className="audio-source"
                  role="button"
                  tabIndex={0}
                  aria-label={"拖入音乐 " + basename(asset.path)}
                  onPointerDown={(e) =>
                    p.startDrag(e, { kind: "audio", paths: [asset.path] })
                  }
                >
                  <Music2 size={15} />
                  <span>{basename(asset.path)}</span>
                  <small>{asset.duration?.toFixed(1)}s</small>
                </div>
              ))}
            <p className="small muted">轨道片段 · 选择后调整入点 / 出点</p>
            {p.project.music.map((track, index) => {
              const info = p.assets.find((a) => a.path === track.path);
              return (
                <div
                  className={
                    "music-card " +
                    (p.selectedAudio.includes(index) ? "selected" : "")
                  }
                  role="group"
                  aria-label={"音乐片段参数 " + (index + 1)}
                  onClick={(e) => p.selectAudio(index, e)}
                  onContextMenu={(e) => p.audioContext(e, index, 0)}
                  key={`${track.path}-${index}`}
                >
                  <div className="music-card-title">
                    <span className="music-symbol">
                      <AudioLines size={18} />
                    </span>
                    <span>
                      <b>{basename(track.path)}</b>
                      <small>
                        曲目 {index + 1} · {(info?.duration ?? 0).toFixed(1)} 秒
                      </small>
                    </span>
                    <button
                      title="移除音乐"
                      className="icon-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        p.removeMusic(index);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="mini-wave">
                    {(info?.waveform ?? [])
                      .filter((_, i) => i % 6 === 0)
                      .map((v, i) => (
                        <i
                          key={i}
                          style={{ height: `${Math.max(10, v * 100)}%` }}
                        />
                      ))}
                  </div>
                  <div className="music-trim">
                    <label>
                      入点 / 秒
                      <input
                        type="number"
                        min="0"
                        max={track.end ?? info?.duration ?? 99999}
                        step=".1"
                        value={track.start}
                        onChange={(e) =>
                          p.updateTrack(index, "start", +e.target.value)
                        }
                      />
                    </label>
                    <label>
                      出点 / 秒
                      <input
                        type="number"
                        min={track.start + 0.1}
                        max={info?.duration ?? 99999}
                        step=".1"
                        value={track.end ?? info?.duration ?? 0}
                        onChange={(e) =>
                          p.updateTrack(index, "end", +e.target.value)
                        }
                      />
                    </label>
                  </div>
                  <p className="small muted">
                    使用{" "}
                    {Math.max(
                      0,
                      (track.end ?? info?.duration ?? 0) - track.start,
                    ).toFixed(1)}{" "}
                    秒 · 按列表顺序拼接
                  </p>
                </div>
              );
            })}
            {!p.project.music.length && (
              <div className="library-empty">
                <Music2 size={30} />
                <h3>从一段音乐开始</h3>
                <p>
                  支持多首音乐和片段选择
                  <br />
                  节奏由你决定
                </p>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="library-bottom">
        <ArrowDownToLine size={13} />
        <span>素材保留在本地 · 原文件不变</span>
      </div>
    </aside>
  );
}
