import { useRef } from "react";
import type { DragPayload } from "./types";

export type StartDrag = (
  event: React.PointerEvent,
  payload: DragPayload,
) => void;
export function usePointerDrag(
  move: (payload: DragPayload, x: number, y: number) => void,
  drop: (payload: DragPayload, x: number, y: number) => void,
  end: () => void,
) {
  const suppressClick = useRef(false);
  const start: StartDrag = (event, payload) => {
    if (event.button !== 0) return;
    const origin = { x: event.clientX, y: event.clientY },
      target = event.currentTarget;
    let dragging = false;
    const onMove = (e: PointerEvent) => {
      if (
        !dragging &&
        Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 5
      ) {
        dragging = true;
        target.setPointerCapture(e.pointerId);
      }
      if (dragging) move(payload, e.clientX, e.clientY);
    };
    const finish = (e: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      if (target.hasPointerCapture(e.pointerId))
        target.releasePointerCapture(e.pointerId);
      if (dragging) {
        suppressClick.current = true;
        drop(payload, e.clientX, e.clientY);
        setTimeout(() => {
          suppressClick.current = false;
        }, 0);
      }
      end();
    };
    const cancel = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      end();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("pointercancel", cancel, { once: true });
  };
  return { start, consumeClick: () => suppressClick.current };
}
