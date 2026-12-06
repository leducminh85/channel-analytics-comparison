"use client";

import { useEffect, useRef } from "react";

/**
 * Infinite scroll: returns a ref for a sentinel element placed after the last row.
 * `onLoadMore` runs whenever the sentinel scrolls near the viewport (or its scroll container)
 * while `enabled` is true, so lists show a first page and load the next one as the user scrolls.
 */
export function useLoadMore<T extends Element = HTMLDivElement>(onLoadMore: () => void, enabled: boolean) {
  const ref = useRef<T | null>(null);
  const callback = useRef(onLoadMore);
  useEffect(() => { callback.current = onLoadMore; });
  useEffect(() => {
    const node = ref.current;
    if (!node || !enabled) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) callback.current();
    }, { rootMargin: "400px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled]);
  return ref;
}
