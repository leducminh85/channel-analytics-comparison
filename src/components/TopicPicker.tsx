"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Plus, Search } from "lucide-react";
import { useAnchoredPopover } from "@/lib/useAnchoredPopover";

type Topic = { id: string; name: string };
const SEARCH_FROM = 8;

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

/** "+ Chủ đề" on a video: ticks several topics in one go. A list under the button, or a sheet on phones. */
export default function TopicPicker({ topics, selected, onToggle, onClose }: {
  topics: Topic[]; selected: string[]; onToggle: (topicId: string, on: boolean) => void; onClose: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  // Ticked topics first, in the order they had on opening: rows must not jump under the pointer.
  const [order, setOrder] = useState<Topic[]>([]);
  const { trigger, open, show, hide, popupProps } = useAnchoredPopover({ minWidth: 260, maxHeight: 320, sheet: true });
  const wanted = plain(query.trim());
  const shown = order.filter(topic => plain(topic.name).includes(wanted));

  const start = () => {
    setQuery("");
    setOrder([...topics].sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)) || a.name.localeCompare(b.name, "vi")));
    show();
  };

  return (
    <>
      <button ref={trigger} type="button" aria-label="Chọn chủ đề cho video" aria-expanded={open} aria-controls={id} onClick={() => open ? hide() : start()}
        className={`inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-md border border-dashed px-2 text-[12px] font-medium transition-colors sm:h-6 sm:px-1.5 ${open ? "border-[#7357FF] text-[#7357FF]" : "border-[#B9A9FF] bg-white text-[#667085] hover:border-[#7357FF] hover:text-[#7357FF]"}`}>
        <Plus className="h-3 w-3" aria-hidden="true" />Chủ đề
      </button>
      {/* In the body: the browser closes a popover whose row is moved, which happens when the table is sorted again. */}
      {createPortal(<div id={id} {...popupProps}
        onToggle={event => { popupProps.onToggle(event); if (event.newState === "closed") onClose(); }}
        className="overflow-y-auto rounded-xl border border-[#E5EAF4] bg-white shadow-xl backdrop:bg-slate-900/40 sm:backdrop:bg-transparent">
        {open && (
          <>
            <div className="sticky top-0 z-[1] flex items-center gap-2 border-b border-[#F1F4FF] bg-white p-2">
              {topics.length >= SEARCH_FROM ? (
                <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg bg-[#F7F9FF] px-2.5 text-[#98A2B3] sm:h-8">
                  <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm chủ đề" aria-label="Tìm chủ đề"
                    className="w-full min-w-0 bg-transparent text-base text-[#20263A] outline-none placeholder:text-[#98A2B3] sm:text-xs" />
                </label>
              ) : <span className="flex-1 px-1.5 text-sm font-semibold text-[#20263A] sm:text-xs">Chọn chủ đề</span>}
              <button type="button" onClick={hide} className="h-10 shrink-0 rounded-lg px-3 text-sm font-semibold text-[#7357FF] hover:bg-[#EEE9FF] sm:h-8 sm:text-xs">Xong</button>
            </div>
            <div className="p-1.5">
              {shown.map(topic => {
                const on = selected.includes(topic.id);
                return (
                  <button key={topic.id} type="button" role="checkbox" aria-checked={on} onClick={() => onToggle(topic.id, !on)}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm text-[#20263A] hover:bg-[#F7F9FF] sm:min-h-8 sm:text-xs">
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border sm:h-4 sm:w-4 sm:rounded ${on ? "border-[#7357FF] bg-[#7357FF] text-white" : "border-[#CBD5E1]"}`}>
                      {on && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 break-words">{topic.name}</span>
                  </button>
                );
              })}
              {!shown.length && <p className="px-2 py-3 text-center text-sm text-[#667085] sm:text-xs">Không có chủ đề này</p>}
            </div>
          </>
        )}
      </div>, document.body)}
    </>
  );
}
