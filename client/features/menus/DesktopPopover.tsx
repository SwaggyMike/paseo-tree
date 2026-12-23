import type React from "react";
import { useCallback, useLayoutEffect, useRef } from "react";

export type PopoverAnchor = { x: number; y: number; keyboard?: boolean };

const STEPS: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowUp: (index, count) => (index <= 0 ? count : index) - 1,
  Home: () => 0,
  End: (_, count) => count - 1,
};

const itemsIn = (menu: HTMLElement) =>
  Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));

export function DesktopPopover({
  anchor,
  title,
  onClose,
  children,
}: {
  anchor: PopoverAnchor;
  title: string;
  onClose: () => void;
  children: (select: (run: () => void) => void) => React.ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Give focus back before acting. An item can open a Paseo dialog, and Paseo
  // returns focus to whatever had it when the dialog opened.
  const leave = useCallback((next: () => void) => {
    const el = popup.current;
    const focusInside = el?.contains(el.ownerDocument.activeElement);
    if (focusInside && opener.current instanceof HTMLElement) {
      opener.current.focus({ preventScroll: true });
    }
    next();
  }, []);

  useLayoutEffect(() => {
    const el = popup.current;
    if (!el) return;
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    opener.current = doc.activeElement;
    el.showPopover();
    const first = anchor.keyboard && itemsIn(el)[0];
    (first || el).focus({ preventScroll: true });
    const close = () => leave(() => onCloseRef.current());
    const onPointerDown = (event: PointerEvent) => {
      if (!event.composedPath().includes(el)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    // Close only when something the menu sits inside scrolls. The menu's own
    // scrolling and a chat streaming elsewhere leave it alone.
    const onScroll = ({ target }: Event) => {
      if (target instanceof Node && target !== el && target.contains(el)) {
        close();
      }
    };
    doc.addEventListener("pointerdown", onPointerDown, true);
    doc.addEventListener("keydown", onKeyDown, true);
    doc.addEventListener("scroll", onScroll, true);
    win?.addEventListener("resize", close);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, true);
      doc.removeEventListener("keydown", onKeyDown, true);
      doc.removeEventListener("scroll", onScroll, true);
      win?.removeEventListener("resize", close);
    };
  }, [leave]);

  useLayoutEffect(() => {
    const el = popup.current;
    if (!el) return;
    const { clientWidth, clientHeight } = el.ownerDocument.documentElement;
    const fit = (at: number, size: number, room: number) =>
      Math.max(6, Math.min(at, room - size - 6)) + "px";
    el.style.left = fit(anchor.x, el.offsetWidth, clientWidth);
    el.style.top = fit(anchor.y, el.offsetHeight, clientHeight);
  }, [anchor]);

  return (
    <div
      ref={popup}
      role="menu"
      aria-label={title}
      popover="manual"
      tabIndex={-1}
      onKeyDown={(event) => {
        const step = STEPS[event.key];
        const items = itemsIn(event.currentTarget);
        if (!step || !items.length) return;
        event.preventDefault();
        const index = items.indexOf(event.target as HTMLElement);
        const next = items[step(index, items.length)];
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: "nearest" });
      }}
      onDragStart={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      style={{
        position: "fixed",
        inset: "auto",
        padding: 0,
        border: 0,
        margin: 0,
        background: "transparent",
        borderRadius: 8,
        boxShadow: "0 4px 8px rgba(0,0,0,.2)",
        width: 260,
        maxWidth: "calc(100vw - 12px)",
        maxHeight: "calc(100dvh - 12px)",
        overflow: "auto",
        outline: "none",
      }}
    >
      {children(leave)}
    </div>
  );
}
