"use client";

import { Fragment, useState } from "react";
import { useLoadMore } from "@/lib/useLoadMore";

/**
 * Renders the first `step` items, then `step` more each time the user scrolls to the end.
 * For lists whose data is already on the page; `placeholder` is shown while more are on the way.
 */
export default function ProgressiveList<T>({ items, step = 24, render, placeholder, itemKey, placeholderClassName = "" }: {
  items: T[];
  step?: number;
  render: (item: T, index: number) => React.ReactNode;
  placeholder: React.ReactNode;
  itemKey: (item: T) => string;
  /** Classes for the placeholder box (e.g. a full-width grid row that repeats the grid). */
  placeholderClassName?: string;
}) {
  const [shown, setShown] = useState(step);
  const more = shown < items.length;
  const sentinel = useLoadMore(() => setShown(count => count + step), more);
  return (
    <>
      {items.slice(0, shown).map((item, index) => <Fragment key={itemKey(item)}>{render(item, index)}</Fragment>)}
      {more && <div ref={sentinel} className={placeholderClassName}>{placeholder}</div>}
    </>
  );
}
