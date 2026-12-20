"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A popover pinned under (or above) its trigger. Wheel scrolling inside the panel
 * only scrolls the panel, never the page; scrolling or resizing the page closes it
 * so the panel can never drift away from its trigger. With `sheet`, phones get it near the
 * top of the screen instead, where the keyboard cannot cover it or close it.
 */
export function useAnchoredPopover({ maxHeight = 360, minWidth = 0, sheet = false }: { maxHeight?: number; minWidth?: number; sheet?: boolean } = {}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const asSheet = useRef(false);
  const [open, setOpen] = useState(false);

  function show() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || !popup.current) return;
    asSheet.current = sheet && window.innerWidth < 640;
    if (asSheet.current) {
      Object.assign(popup.current.style, { width: `${window.innerWidth - 24}px`, left: "12px", top: "72px", bottom: "auto", maxHeight: "50dvh" });
      popup.current.showPopover();
      return;
    }
    const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - 16);
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const placeBelow = below >= Math.min(maxHeight, above);
    Object.assign(popup.current.style, {
      width: `${width}px`,
      left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
      top: placeBelow ? `${rect.bottom + 6}px` : "auto",
      bottom: placeBelow ? "auto" : `${window.innerHeight - rect.top + 6}px`,
      maxHeight: `${Math.min(maxHeight, Math.max(placeBelow ? below : above, 120))}px`,
    });
    popup.current.showPopover();
  }
  function hide() { popup.current?.hidePopover(); }

  useEffect(() => {
    const panel = popup.current;
    if (!panel || !open) return;
    const inside = (target: EventTarget | null) => target instanceof Node && panel.contains(target);
    const close = () => { if (!asSheet.current && panel.matches(":popover-open")) panel.hidePopover(); };
    const onPageScroll = (event: Event) => { if (!inside(event.target)) close(); };
    const onPageWheel = (event: WheelEvent) => { if (!inside(event.target)) close(); };
    // Scroll the panel by hand so the wheel never chains to the page behind it.
    const onPanelWheel = (event: WheelEvent) => {
      event.preventDefault();
      const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? panel.clientHeight : 1;
      panel.scrollTop += event.deltaY * step;
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onPageScroll, true);
    window.addEventListener("wheel", onPageWheel, true);
    panel.addEventListener("wheel", onPanelWheel, { passive: false });
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onPageScroll, true);
      window.removeEventListener("wheel", onPageWheel, true);
      panel.removeEventListener("wheel", onPanelWheel);
    };
  }, [open]);

  const popupProps = {
    ref: popup,
    popover: "auto" as const,
    onToggle: (event: React.ToggleEvent<HTMLDivElement>) => setOpen(event.newState === "open"),
    // overscroll-behavior covers touch scrolling, which the wheel handler cannot.
    style: { position: "fixed", inset: "auto", margin: 0, overscrollBehavior: "contain" } as const,
  };
  return { trigger, popup, open, show, hide, popupProps };
}
