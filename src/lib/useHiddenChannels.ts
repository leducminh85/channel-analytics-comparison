"use client";

import { useCallback, useSyncExternalStore } from "react";

// Channels a viewer hid on one chart, remembered per browser for each group + chart.
const changeEvent = "channelCompare.hiddenChannelsChanged";
const memory = new Map<string, string>();

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(changeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(changeEvent, onChange);
  };
}

function read(key: string) {
  try { return window.localStorage.getItem(key) ?? "[]"; }
  catch { return memory.get(key) ?? "[]"; }
}

function parse(raw: string): string[] {
  try { const value: unknown = JSON.parse(raw); return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []; }
  catch { return []; }
}

export function useHiddenChannels(groupId: string, chart: string) {
  const key = `channelCompare.hiddenChannels.${groupId}.${chart}`;
  const raw = useSyncExternalStore(subscribe, () => read(key), () => "[]");

  const hidden = parse(raw);

  const save = useCallback((ids: string[]) => {
    const value = JSON.stringify(ids);
    memory.set(key, value);
    try { if (ids.length) window.localStorage.setItem(key, value); else window.localStorage.removeItem(key); }
    catch { /* Storage blocked: keep the choice for this session only. */ }
    window.dispatchEvent(new Event(changeEvent));
  }, [key]);

  const toggle = useCallback((id: string) => {
    const current = new Set(parse(read(key)));
    if (current.has(id)) current.delete(id); else current.add(id);
    save([...current]);
  }, [key, save]);

  return { hidden: new Set(hidden), toggle, showAll: () => save([]) };
}
