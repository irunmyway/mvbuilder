import { useEffect, useRef, useState } from "react";
import type { Plan, Slot } from "../types";
import { mediaUrl } from "../bridge";
import { FrameStore } from "../preview/frames";
import { Compositor, fitFrame } from "../preview/composite";
import { sceneAt } from "../preview/scene";

export default function RealtimePreview({
  plan,
  time,
  playing,
}: {
  plan: Plan;
  time: number;
  playing: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    props = useRef({ plan, time, playing });
  props.current = { plan, time, playing };
  const [error, setError] = useState("");
  useEffect(() => {
    const store = new FrameStore(),
      compositor = new Compositor();
    const a = document.createElement("canvas"),
      b = document.createElement("canvas");
    let raf = 0,
      lastSignature = "",
      lastPlan: Plan | null = null,
      lastError = "";
    const draw = () => {
      const { plan, time, playing } = props.current;
      if (!canvas.current) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const scene = sceneAt(plan, time),
        output = canvas.current;
      const scale = Math.min(
        1,
        640 / Math.max(plan.export.width, plan.export.height),
      );
      const w = Math.max(1, Math.round(plan.export.width * scale)),
        h = Math.max(1, Math.round(plan.export.height * scale));
      if (output.width !== w || output.height !== h) {
        output.width = a.width = b.width = w;
        output.height = a.height = b.height = h;
        lastSignature = "";
      }
      const active = new Set<string>();
      const frame = (slot: Slot) => {
        const medium = plan.media.find((m) => m.id === slot.media_id);
        if (!medium) return;
        const key =
          medium.kind === "video"
            ? `${slot.index}:${medium.path}`
            : medium.path;
        active.add(key);
        const elapsed = Math.max(0, scene.at - slot.start),
          available = Math.max(
            0.01,
            (medium.source_end ?? 0) - slot.source_start,
          );
        const sourceTime =
          medium.kind === "gif"
            ? slot.source_start + (elapsed % available)
            : medium.kind === "video"
              ? Math.min(
                  slot.source_start + elapsed,
                  (medium.source_end ?? Infinity) - 0.025,
                )
              : 0;
        return store.get(
          key,
          mediaUrl(medium.path),
          medium.kind,
          sourceTime,
          playing,
        );
      };
      const incoming = frame(scene.current),
        outgoing = scene.previous ? frame(scene.previous) : undefined;
      store.pauseInactive(active);
      const signature = `${time.toFixed(5)}:${playing}:${store.revision}:${w}:${h}`;
      if (signature !== lastSignature || lastPlan !== plan || playing) {
        fitFrame(b, incoming, plan.export.fit);
        if (scene.previous) fitFrame(a, outgoing, plan.export.fit);
        compositor.draw(output, a, b, scene.transition, scene.progress);
        output.dataset.time = scene.at.toFixed(5);
        output.dataset.transition = scene.transition;
        output.dataset.progress = scene.progress.toFixed(4);
        output.dataset.ready = String(Boolean(incoming) && (!scene.previous || Boolean(outgoing)));
        lastSignature = signature;
        lastPlan = plan;
      }
      if (store.error !== lastError) {
        lastError = store.error;
        setError(lastError);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      store.dispose();
    };
  }, []);
  return (
    <>
      <canvas
        ref={canvas}
        className="realtime-canvas"
        aria-label="实时转场预览"
      />
      {error && <span className="preview-error">{error}</span>}
    </>
  );
}
