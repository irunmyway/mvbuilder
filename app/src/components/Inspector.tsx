import {
  ChevronDown,
  CircleHelp,
  FileVideo,
  LockKeyhole,
  SlidersHorizontal,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import type {
  ExportSettings,
  Plan,
  Project,
  Slot,
  TransitionName,
} from "../types";
import { basename, estimateMiB, PRESETS, seconds } from "../editor";

export const transitions: [TransitionName, string][] = [
  ["cut", "直接切换"],
  ["fade", "柔和淡化"],
  ["dissolve", "颗粒溶解"],
  ["wipeleft", "向左擦除"],
  ["wiperight", "向右擦除"],
  ["slideleft", "滑动推移"],
  ["circleopen", "圆形展开"],
  ["fadeblack", "淡入黑场"],
  ["pixelize", "像素过渡"],
];
interface Props {
  project: Project;
  plan: Plan | null;
  selected: number;
  selectionCount: number;
  previewTransition: () => void;
  tab: string;
  setTab: (v: string) => void;
  updateProject: (p: Project) => void;
  updateSlot: (v: Partial<Slot>) => void;
  assign: (i: number, id: string) => void;
  updateExport: (e: ExportSettings) => void;
  exportVideo: () => void;
  analyze: () => void;
  busy: boolean;
}
export default function Inspector(p: Props) {
  const slot = p.plan?.timeline[p.selected];
  const medium = p.plan?.media.find((m) => m.id === slot?.media_id);
  const settings = p.project.export;
  const updateBeat = (key: string, value: number | string) =>
    p.updateProject({
      ...p.project,
      beats: { ...p.project.beats, [key]: value },
    });
  return (
    <aside className="inspector-panel">
      <div className="inspector-tabs">
        {[
          ["clip", "片段"],
          ["beats", "节奏"],
          ["export", "导出"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={p.tab === id ? "active" : ""}
            onClick={() => p.setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="inspector-content">
        {p.tab === "clip" && (
          <>
            {slot && p.selectionCount > 0 ? (
              <>
                <div className="section-heading">
                  <span>
                    {p.selectionCount > 1
                      ? `已选 ${p.selectionCount} 个片段`
                      : `片段 ${String(p.selected + 1).padStart(2, "0")}`}
                  </span>
                  <span className="subtle-badge">
                    {slot.duration.toFixed(2)} 秒
                  </span>
                </div>
                {p.selectionCount > 1 && (
                  <p className="help-text">
                    素材、锁定和转场修改会应用到所有选中片段。
                  </p>
                )}
                <label className="field-label">
                  使用素材
                  <select
                    aria-label="当前片段素材"
                    value={slot.media_id}
                    onChange={(e) => p.assign(p.selected, e.target.value)}
                  >
                    {p.plan?.media.map((m) => (
                      <option key={m.id} value={m.id}>
                        {basename(m.path)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="readout-grid">
                  <div>
                    <span>时间线入点</span>
                    <b>{seconds(slot.start)}</b>
                  </div>
                  <div>
                    <span>时间线出点</span>
                    <b>{seconds(slot.end)}</b>
                  </div>
                </div>
                <label className="toggle-row">
                  <span>
                    <LockKeyhole size={13} />
                    锁定素材分配
                  </span>
                  <input
                    type="checkbox"
                    checked={slot.locked}
                    onChange={(e) => p.updateSlot({ locked: e.target.checked })}
                  />
                </label>
                {medium?.kind !== "image" && p.selectionCount === 1 && (
                  <label className="field-label">
                    素材起点 / 秒
                    <input
                      type="number"
                      aria-label="素材源起点"
                      step=".1"
                      min={medium?.source_start ?? 0}
                      max={(medium?.source_end ?? 0) - 0.05}
                      value={slot.source_start}
                      onChange={(e) =>
                        p.updateSlot({
                          source_start: +e.target.value,
                          locked: true,
                        })
                      }
                    />
                  </label>
                )}
                <div className="inspector-separator" />
                <div className="section-heading">
                  <span>
                    <SlidersHorizontal size={14} />
                    出场转场
                  </span>
                  <span className="muted small">
                    {p.selected === p.plan!.timeline.length - 1
                      ? "片尾不应用"
                      : "切点开始生效"}
                  </span>
                </div>
                <div className="transition-grid">
                  {transitions.map(([name, label], i) => (
                    <button
                      key={name}
                      className={`transition-tile ${slot.transition.name === name ? "active" : ""}`}
                      onClick={() =>
                        p.updateSlot({
                          transition: { ...slot.transition, name },
                        })
                      }
                      aria-label={`转场 ${label}`}
                      aria-pressed={slot.transition.name === name}
                    >
                      <span className={`transition-art effect-${i}`}>
                        <i />
                        <i />
                      </span>
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
                <button
                  className="outline-button full-width"
                  onClick={p.previewTransition}
                  disabled={p.selected === p.plan!.timeline.length - 1}
                >
                  预览此转场
                </button>
                <div className="slider-label">
                  <span>转场时长</span>
                  <b>{slot.transition.duration.toFixed(2)} s</b>
                </div>
                <input
                  aria-label="转场时长"
                  className="full-range"
                  type="range"
                  min="0"
                  max="2"
                  step=".05"
                  value={slot.transition.duration}
                  onChange={(e) =>
                    p.updateSlot({
                      transition: {
                        ...slot.transition,
                        duration: +e.target.value,
                      },
                    })
                  }
                />
                <p className="help-text">
                  实际过渡不超过相邻片段较短者的一半，自动对齐到整帧。
                </p>
                <div className="reason-box">
                  <Sparkles size={14} />
                  <p>{slot.reason}</p>
                </div>
              </>
            ) : (
              <div className="inspector-empty">
                <SlidersHorizontal size={30} />
                <h3>每一帧，都由你掌控</h3>
                <p>完成自动编排后，选择时间线上的片段，调整素材和转场。</p>
              </div>
            )}
          </>
        )}
        {p.tab === "beats" && (
          <>
            <div className="section-heading">
              <span>
                <WandSparkles size={14} />
                节奏编排
              </span>
              <span className="subtle-badge">本地分析</span>
            </div>
            <div className="analysis-metrics">
              <div>
                <span>检测 BPM</span>
                <b>{p.plan?.music[0]?.bpm?.toFixed(1) ?? "—"}</b>
              </div>
              <div>
                <span>检测拍数</span>
                <b>
                  {p.plan?.music.reduce((n, t) => n + t.beats.length, 0) ?? "—"}
                </b>
              </div>
            </div>
            <label className="field-label">
              剪辑密度
              <select
                aria-label="剪辑密度"
                value={p.project.beats.beats_per_cut}
                onChange={(e) => updateBeat("beats_per_cut", +e.target.value)}
              >
                <option value="1">每 1 拍 · 快速</option>
                <option value="2">每 2 拍 · 动感</option>
                <option value="4">每 4 拍 · 均衡</option>
                <option value="8">每 8 拍 · 舒缓</option>
              </select>
            </label>
            <label className="field-label">
              打点策略
              <select
                aria-label="打点策略"
                value={p.project.beats.mode}
                onChange={(e) =>
                  p.updateProject({
                    ...p.project,
                    beats: {
                      ...p.project.beats,
                      mode: e.target.value as Project["beats"]["mode"],
                      manual_markers:
                        e.target.value === "auto"
                          ? []
                          : p.project.beats.manual_markers,
                    },
                  })
                }
              >
                <option value="merge">自动 + 手工标记</option>
                <option value="auto">仅自动打点</option>
                <option value="manual">仅手工切点</option>
              </select>
            </label>
            <div className="two-fields">
              <label className="field-label">
                最短片段 / 秒
                <input
                  aria-label="最短片段"
                  type="number"
                  min=".1"
                  max="60"
                  step=".1"
                  value={p.project.beats.min_cut}
                  onChange={(e) => updateBeat("min_cut", +e.target.value)}
                />
              </label>
              <label className="field-label">
                最大片段 / 秒
                <input
                  aria-label="最大片段"
                  type="number"
                  min=".1"
                  max="60"
                  step=".1"
                  value={p.project.beats.max_cut}
                  onChange={(e) => updateBeat("max_cut", +e.target.value)}
                />
              </label>
            </div>
            <label className="field-label">
              作品主题
              <textarea
                placeholder="例如：从安静海边进入热闹派对"
                value={p.project.theme}
                onChange={(e) =>
                  p.updateProject({ ...p.project, theme: e.target.value })
                }
              />
            </label>
            <p className="help-text">
              调整参数后重新编排生效。已有手动编辑会按当前切点和锁定项保留。
            </p>
            <div className="inspector-separator" />
            <label className="toggle-row">
              <span>
                <Sparkles size={14} />
                本地视觉 AI
              </span>
              <input
                aria-label="启用本地 AI"
                type="checkbox"
                checked={p.project.ai.enabled}
                onChange={(e) =>
                  p.updateProject({
                    ...p.project,
                    ai: { ...p.project.ai, enabled: e.target.checked },
                  })
                }
              />
            </label>
            {p.project.ai.enabled && (
              <label className="field-label">
                Ollama 视觉模型
                <input
                  placeholder="已安装的模型名称"
                  value={p.project.ai.model}
                  onChange={(e) =>
                    p.updateProject({
                      ...p.project,
                      ai: { ...p.project.ai, model: e.target.value },
                    })
                  }
                />
              </label>
            )}
            <p className="help-text">
              默认无需 AI。视觉模型可补充画面主题判断，连接失败时使用本地规则。
            </p>
            {p.plan?.ai.status === "fallback" && (
              <div className="inline-warning">
                AI 未成功，已使用本地规则。{p.plan.ai.error}
              </div>
            )}
            <button
              className="primary full-width"
              disabled={p.busy}
              onClick={p.analyze}
            >
              <WandSparkles size={15} />
              重新自动编排
            </button>
            <div className="footnote">
              <CircleHelp size={13} />
              节拍证据分数不是准确率。弱节奏与变速音乐建议手动复核。
            </div>
          </>
        )}
        {p.tab === "export" && (
          <>
            <div className="section-heading">
              <span>
                <FileVideo size={15} />
                导出设置
              </span>
            </div>
            <div className="preset-grid">
              {[
                ["short", "抖音 / 竖屏", "9:16"],
                ["tv", "TV / 横屏", "16:9"],
                ["square", "方形视频", "1:1"],
                ["web", "网页视频", "WebM"],
              ].map(([key, label, ratio]) => (
                <button
                  key={key}
                  aria-label={`导出预设 ${label}`}
                  className={
                    settings.width === PRESETS[key].width &&
                    settings.height === PRESETS[key].height &&
                    settings.container === PRESETS[key].container
                      ? "active"
                      : ""
                  }
                  onClick={() => p.updateExport({ ...PRESETS[key] })}
                >
                  <span>{ratio}</span>
                  <b>{label}</b>
                </button>
              ))}
            </div>
            <div className="two-fields">
              <label className="field-label">
                宽度
                <input
                  aria-label="导出宽度"
                  type="number"
                  min="64"
                  max="7680"
                  step="2"
                  value={settings.width}
                  onChange={(e) =>
                    p.updateExport({ ...settings, width: +e.target.value })
                  }
                />
              </label>
              <label className="field-label">
                高度
                <input
                  aria-label="导出高度"
                  type="number"
                  min="64"
                  max="7680"
                  step="2"
                  value={settings.height}
                  onChange={(e) =>
                    p.updateExport({ ...settings, height: +e.target.value })
                  }
                />
              </label>
            </div>
            <div className="two-fields">
              <label className="field-label">
                帧率
                <select
                  aria-label="帧率"
                  value={settings.fps}
                  onChange={(e) =>
                    p.updateExport({ ...settings, fps: +e.target.value })
                  }
                >
                  {[12, 24, 25, 30, 50, 60].map((f) => (
                    <option key={f} value={f}>
                      {f} fps
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                封装
                <select
                  aria-label="封装格式"
                  value={settings.container}
                  onChange={(e) =>
                    p.updateExport({
                      ...settings,
                      container: e.target.value as ExportSettings["container"],
                      codec:
                        e.target.value === "webm"
                          ? "vp9"
                          : settings.codec === "vp9"
                            ? "h264"
                            : settings.codec,
                    })
                  }
                >
                  {["mp4", "mkv", "webm"].map((f) => (
                    <option key={f} value={f}>
                      {f.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field-label">
              视频编码
              <select
                aria-label="视频编码"
                value={settings.codec}
                onChange={(e) =>
                  p.updateExport({
                    ...settings,
                    codec: e.target.value as ExportSettings["codec"],
                  })
                }
              >
                {(settings.container === "webm"
                  ? [["vp9", "VP9"]]
                  : settings.container === "mp4"
                    ? [
                        ["h264", "H.264 · 兼容性优先"],
                        ["hevc", "H.265 · 高压缩"],
                      ]
                    : [
                        ["h264", "H.264"],
                        ["hevc", "H.265"],
                        ["vp9", "VP9"],
                      ]
                ).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <div className="two-fields">
              <label className="field-label">
                视频 / kbps
                <input
                  aria-label="视频码率"
                  type="number"
                  min="100"
                  max="200000"
                  step="500"
                  value={settings.video_kbps}
                  onChange={(e) =>
                    p.updateExport({ ...settings, video_kbps: +e.target.value })
                  }
                />
              </label>
              <label className="field-label">
                音频 / kbps
                <select
                  aria-label="音频码率"
                  value={settings.audio_kbps}
                  onChange={(e) =>
                    p.updateExport({ ...settings, audio_kbps: +e.target.value })
                  }
                >
                  {[64, 128, 192, 256, 320].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field-label">
              画面适配
              <select
                aria-label="画面适配"
                value={settings.fit}
                onChange={(e) =>
                  p.updateExport({
                    ...settings,
                    fit: e.target.value as "contain" | "cover",
                  })
                }
              >
                <option value="contain">完整画面 · 必要时留边</option>
                <option value="cover">铺满画面 · 居中裁切</option>
              </select>
            </label>
            <div className="size-estimate">
              <span>预估导出大小</span>
              <div>
                <strong>
                  {estimateMiB(p.plan?.duration ?? 0, settings).toFixed(1)}
                </strong>
                <span>MiB</span>
              </div>
              <small>基于目标码率估算，实际大小随画面变化</small>
            </div>
            <button
              className="primary full-width"
              onClick={p.exportVideo}
              disabled={!p.plan || p.busy}
            >
              <FileVideo size={15} />
              导出视频
            </button>
          </>
        )}
      </div>
      <div className="inspector-bottom">
        <span className="status-dot" />
        本地工作流
        <ChevronDown size={12} />
      </div>
    </aside>
  );
}
