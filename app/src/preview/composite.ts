import type { TransitionName } from "../types";
import type { FrameImage } from "./frames";

export function fitFrame(
  target: HTMLCanvasElement,
  source: FrameImage | undefined,
  fit: "contain" | "cover",
) {
  const ctx = target.getContext("2d")!;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, target.width, target.height);
  if (!source) return;
  const width =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const height =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;
  if (!width || !height) return;
  const scale = (fit === "cover" ? Math.max : Math.min)(
    target.width / width,
    target.height / height,
  );
  ctx.drawImage(
    source,
    (target.width - width * scale) / 2,
    (target.height - height * scale) / 2,
    width * scale,
    height * scale,
  );
}

export class Compositor {
  private mask = document.createElement("canvas");
  private small = document.createElement("canvas");
  private noise?: ImageData;
  draw(
    output: HTMLCanvasElement,
    a: HTMLCanvasElement,
    b: HTMLCanvasElement,
    name: TransitionName,
    p: number,
  ) {
    const ctx = output.getContext("2d")!,
      w = output.width,
      h = output.height;
    p = Math.max(0, Math.min(1, p));
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    if (name === "cut" || p >= 1) {
      ctx.drawImage(b, 0, 0);
      return;
    }
    if (p <= 0) {
      ctx.drawImage(a, 0, 0);
      return;
    }
    if (name === "slideleft") {
      ctx.drawImage(a, -p * w, 0);
      ctx.drawImage(b, (1 - p) * w, 0);
      return;
    }
    if (name === "fadeblack") {
      ctx.globalAlpha = Math.abs(1 - 2 * p);
      ctx.drawImage(p < 0.5 ? a : b, 0, 0);
      ctx.globalAlpha = 1;
      return;
    }
    if (name === "pixelize") {
      const block = Math.max(1, Math.round(Math.min(p, 1 - p) * 80));
      this.small.width = Math.max(1, Math.ceil(w / block));
      this.small.height = Math.max(1, Math.ceil(h / block));
      const small = this.small.getContext("2d")!;
      small.drawImage(a, 0, 0, this.small.width, this.small.height);
      small.globalAlpha = p;
      small.drawImage(b, 0, 0, this.small.width, this.small.height);
      small.globalAlpha = 1;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.small, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      return;
    }
    ctx.drawImage(a, 0, 0);
    if (name === "fade") {
      ctx.globalAlpha = p;
      ctx.drawImage(b, 0, 0);
      ctx.globalAlpha = 1;
      return;
    }
    if (name === "dissolve") {
      if (this.mask.width !== w || this.mask.height !== h) {
        this.mask.width = w;
        this.mask.height = h;
        this.noise = new ImageData(w, h);
      }
      const data = this.noise!.data;
      for (let i = 0; i < w * h; i++) {
        let hash = i + 1;
        hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
        hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
        const n = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
        data[i * 4 + 3] = n < p ? 255 : 0;
      }
      const mask = this.mask.getContext("2d")!;
      mask.globalCompositeOperation = "source-over";
      mask.putImageData(this.noise!, 0, 0);
      mask.globalCompositeOperation = "source-in";
      mask.drawImage(b, 0, 0);
      mask.globalCompositeOperation = "source-over";
      ctx.drawImage(this.mask, 0, 0);
      return;
    }
    ctx.save();
    ctx.beginPath();
    if (name === "wipeleft") ctx.rect((1 - p) * w, 0, p * w, h);
    else if (name === "wiperight") ctx.rect(0, 0, p * w, h);
    else if (name === "circleopen")
      ctx.arc(w / 2, h / 2, Math.hypot(w / 2, h / 2) * p, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(b, 0, 0);
    ctx.restore();
  }
}
