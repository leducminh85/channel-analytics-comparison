"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Users } from "lucide-react";

export type PickerChannel = { id: string; title: string; logo_url: string | null };

export function ChannelAvatar({ channel }: { channel: PickerChannel }) {
  const [failed, setFailed] = useState(false);
  return <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-indigo-50 text-xs font-semibold text-indigo-600">
    {channel.logo_url && !failed ? <Image src={channel.logo_url} alt="" fill sizes="32px" className="object-cover" onError={() => setFailed(true)} /> : channel.title.charAt(0).toUpperCase()}
  </span>;
}

function AllChannelsAvatar() {
  return <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#D7CCFF] bg-[#EEE9FF] text-[#7357FF]">
    <Users size={15} aria-hidden="true" />
  </span>;
}

/**
 * Channel dropdown with logos, shared by the video library and the topics tab.
 * Pass `allLabel` to add a first "whole group" option; it selects with id "" and `selected` null.
 */
export default function ChannelPicker({ channels, selected, onSelect, label = "Chọn kênh xem video", allLabel }: {
  channels: PickerChannel[];
  selected: PickerChannel | null;
  onSelect: (id: string) => void;
  label?: string;
  allLabel?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  function show() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || !popup.current) return;
    const below = window.innerHeight - rect.bottom - 12;
    const height = Math.min(360, Math.max(below, rect.top - 12));
    Object.assign(popup.current.style, {
      width: `${Math.min(rect.width, window.innerWidth - 16)}px`,
      left: `${Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8))}px`,
      top: below >= Math.min(360, rect.top - 12) ? `${rect.bottom + 6}px` : "auto",
      bottom: below >= Math.min(360, rect.top - 12) ? "auto" : `${window.innerHeight - rect.top + 6}px`,
      maxHeight: `${height}px`,
    });
    popup.current.showPopover();
  }
  useEffect(() => {
    const close = (event: Event) => {
      if (event.type === "wheel" && popup.current?.contains(event.target as Node)) return;
      popup.current?.hidePopover();
    };
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close, true);
    return () => { window.removeEventListener("resize", close); window.removeEventListener("wheel", close, true); };
  }, []);
  function choose(channelId: string) {
    onSelect(channelId); popup.current?.hidePopover(); trigger.current?.focus();
  }
  const optionClass = (active: boolean) => `flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition focus-visible:outline-indigo-500 ${active ? "bg-indigo-50 font-semibold text-indigo-700" : "text-slate-600 hover:bg-slate-50"}`;
  return <div className="min-w-0 flex-1" onKeyDown={event => {
    if (event.key === "Escape") { popup.current?.hidePopover(); trigger.current?.focus(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      const options = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("button") || []);
      const current = options.indexOf(document.activeElement as HTMLButtonElement);
      const next = current < 0 ? (event.key === "ArrowDown" ? 0 : options.length - 1) : (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      options[next]?.focus();
    }
  }}>
    <button ref={trigger} aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => open ? popup.current?.hidePopover() : show()} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 focus-visible:outline-indigo-500">
      {selected ? <ChannelAvatar key={selected.id} channel={selected} /> : <AllChannelsAvatar />}
      <span className="min-w-0 flex-1 truncate text-left">{selected ? selected.title : allLabel}</span>
      <ChevronDown size={16} className="shrink-0 text-slate-400" />
    </button>
    <div id={id} ref={popup} popover="auto" onToggle={event => setOpen(event.newState === "open")} style={{ position: "fixed", inset: "auto", margin: 0 }} className="overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
      <div className="px-2 py-2 text-xs font-medium text-slate-400">Chọn kênh · {channels.length}</div>
      <div role="group" aria-label="Danh sách kênh">
        {allLabel && <button aria-pressed={!selected} onClick={() => choose("")} className={optionClass(!selected)}>
          <AllChannelsAvatar /><span className="min-w-0 flex-1 truncate">{allLabel}</span>{!selected && <Check size={16} className="shrink-0" />}
        </button>}
        {channels.map(channel => <button key={channel.id} aria-pressed={selected?.id === channel.id} onClick={() => choose(channel.id)} className={optionClass(selected?.id === channel.id)}>
          <ChannelAvatar channel={channel} /><span className="min-w-0 flex-1 truncate" title={channel.title}>{channel.title}</span>{selected?.id === channel.id && <Check size={16} className="shrink-0" />}
        </button>)}
      </div>
    </div>
  </div>;
}
