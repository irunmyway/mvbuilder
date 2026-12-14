import { decompressFrame, parseGIF } from "gifuct-js";
import { gifFrameIndex } from "./scene";

export type FrameImage =
  HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
type Gif = { frames: HTMLCanvasElement[]; ends: number[] };
type Entry = {
  image?: HTMLImageElement;
  video?: HTMLVideoElement;
  gif?: Gif;
  error?: string;
  loading?: boolean;
  lastUsed: number;
};

export async function decodeGif(data: ArrayBuffer): Promise<Gif> {
  const parsed = parseGIF(data);
  const images = parsed.frames.filter((frame) => "image" in frame);
  const { width, height } = parsed.lsd;
  if (width * height > 32_000_000 || images.length > 1500 || !images.length)
    throw new Error("GIF 尺寸或帧数超出实时预览限制，请使用精确预览");
  // Keep composited frames within a bounded memory budget, including long GIFs.
  const scale = Math.min(
    1,
    640 / Math.max(width, height),
    Math.sqrt((48 * 1024 * 1024) / (images.length * width * height * 4)),
  );
  const full = document.createElement("canvas");
  full.width = width;
  full.height = height;
  const ctx = full.getContext("2d", { willReadFrequently: true })!;
  const patchCanvas = document.createElement("canvas");
  const frames: HTMLCanvasElement[] = [],
    ends: number[] = [];
  let elapsed = 0;
  for (let i = 0; i < images.length; i++) {
    const frame = decompressFrame(images[i], parsed.gct, true);
    const restore =
      frame.disposalType === 3 ? ctx.getImageData(0, 0, width, height) : null;
    patchCanvas.width = frame.dims.width;
    patchCanvas.height = frame.dims.height;
    patchCanvas
      .getContext("2d")!
      .putImageData(
        new ImageData(
          new Uint8ClampedArray(frame.patch),
          frame.dims.width,
          frame.dims.height,
        ),
        0,
        0,
      );
    ctx.drawImage(patchCanvas, frame.dims.left, frame.dims.top);
    const composited = document.createElement("canvas");
    composited.width = Math.max(1, Math.round(width * scale));
    composited.height = Math.max(1, Math.round(height * scale));
    composited
      .getContext("2d")!
      .drawImage(full, 0, 0, composited.width, composited.height);
    frames.push(composited);
    elapsed += Math.max(10, frame.delay || 100) / 1000;
    ends.push(elapsed);
    if (restore) ctx.putImageData(restore, 0, 0);
    else if (frame.disposalType === 2)
      ctx.clearRect(
        frame.dims.left,
        frame.dims.top,
        frame.dims.width,
        frame.dims.height,
      );
    if (i % 24 === 23)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return { frames, ends };
}

export class FrameStore {
  private entries = new Map<string, Entry>();
  private abort = new AbortController();
  revision = 0;
  error = "";

  get(
    key: string,
    url: string,
    kind: "image" | "gif" | "video",
    at: number,
    playing: boolean,
  ): FrameImage | undefined {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { loading: true, lastUsed: performance.now() };
      this.entries.set(key, entry);
      const target = entry;
      if (kind === "gif") {
        fetch(url, { signal: this.abort.signal })
          .then((response) => {
            if (!response.ok) throw new Error("GIF 读取失败");
            return response.arrayBuffer();
          })
          .then(decodeGif)
          .then((gif) => {
            target.gif = gif;
            target.loading = false;
            this.revision++;
          })
          .catch((error) => {
            if (!this.abort.signal.aborted) {
              target.error = String(error);
              this.error = String(error);
              this.revision++;
            }
          });
      } else if (kind === "image") {
        const image = new Image();
        target.image = image;
        image.onload = () => {
          target.loading = false;
          this.revision++;
        };
        image.onerror = () => {
          target.error = "图片无法读取";
          this.error = "部分素材无法读取，请检查源文件";
          this.revision++;
        };
        image.src = url;
      } else {
        const video = document.createElement("video");
        target.video = video;
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.onloadeddata = () => {
          target.loading = false;
          this.revision++;
        };
        video.onseeked = () => {
          this.revision++;
        };
        video.onerror = () => {
          target.error = "视频编码不受当前系统支持";
          this.error = "视频编码不受系统支持，请生成精确预览";
          this.revision++;
        };
        video.src = url;
        video.load();
      }
    }
    entry.lastUsed = performance.now();
    if (entry.gif) return entry.gif.frames[gifFrameIndex(entry.gif.ends, at)];
    if (entry.image?.complete && entry.image.naturalWidth) return entry.image;
    if (entry.video) {
      const video = entry.video;
      if (video.readyState >= 1) {
        const target = Math.max(
          0,
          Math.min(at, Math.max(0, video.duration - 0.025)),
        );
        if (Math.abs(video.currentTime - target) > (playing ? 0.18 : 0.012))
          video.currentTime = target;
        if (playing && target < video.duration - 0.04) {
          if (video.paused) video.play().catch(() => {});
        } else video.pause();
        if (video.readyState >= 2) return video;
      }
    }
    return undefined;
  }

  pauseInactive(active: Set<string>) {
    for (const [key, entry] of this.entries) {
      if (!active.has(key)) entry.video?.pause();
      if (
        this.entries.size > 8 &&
        !active.has(key) &&
        performance.now() - entry.lastUsed > 1000
      ) {
        if (entry.video) {
          entry.video.removeAttribute("src");
          entry.video.load();
        }
        this.entries.delete(key);
      }
    }
  }

  dispose() {
    this.abort.abort();
    for (const entry of this.entries.values()) {
      entry.video?.pause();
      if (entry.video) {
        entry.video.removeAttribute("src");
        entry.video.load();
      }
    }
    this.entries.clear();
  }
}
