import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";

export interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  danger?: boolean;
  shortcut?: string;
}
export interface MenuSpec {
  x: number;
  y: number;
  title: string;
  items: MenuItem[];
}
export default function ContextMenu({
  menu,
  close,
}: {
  menu: MenuSpec;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    ref.current?.focus();
    return () => {
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [close]);
  return createPortal(
    <div
      ref={ref}
      tabIndex={-1}
      role="menu"
      aria-label={menu.title}
      className="context-menu"
      style={{
        left: Math.max(8,Math.min(menu.x, window.innerWidth - 270)),
        top: Math.max(8,Math.min(menu.y, window.innerHeight - menu.items.length * 34 - 48)),
        maxHeight:window.innerHeight-16,
        overflowY:"auto",
      }}
      onContextMenu={(e) => {e.preventDefault();e.stopPropagation();}}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const items = Array.from(
            ref.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ) ?? [],
          );
          const index = items.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          items[
            (index +
              (e.key === "ArrowDown" ? 1 : items.length - 1) +
              items.length) %
              items.length
          ]?.focus();
        }
      }}
    >
      <div className="context-menu-title">{menu.title}</div>
      {menu.items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          disabled={item.disabled}
          className={item.danger ? "danger" : ""}
          onClick={() => {
            close();
            item.action();
          }}
        >
          <span>{item.label}</span>
          {item.shortcut && <kbd>{item.shortcut}</kbd>}
        </button>
      ))}
    </div>, document.body
  );
}
