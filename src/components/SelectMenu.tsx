"use client";

import { useId } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useAnchoredPopover } from "@/lib/useAnchoredPopover";

/** Small styled single-choice dropdown (sort orders and the like) replacing native <select>. */
export default function SelectMenu<T extends string>({ value, options, onChange, label, className = "", size = "sm" }: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
  /** "sm" for compact toolbars, "md" for 40px form-height controls. */
  size?: "sm" | "md";
}) {
  const { trigger, popup, open, show, hide, popupProps } = useAnchoredPopover({ maxHeight: 320, minWidth: 180 });
  const id = useId();
  const current = options.find(([option]) => option === value);

  function choose(next: T) { onChange(next); hide(); trigger.current?.focus(); }
  function focusOption(direction: 1 | -1) {
    const items = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("[role=option]") || []);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const start = index < 0 ? items.findIndex(item => item.getAttribute("aria-selected") === "true") : index;
    items[(Math.max(start, 0) + (index < 0 ? 0 : direction) + items.length) % items.length]?.focus();
  }

  return <div className={`min-w-0 ${className}`} onKeyDown={event => {
    if (event.key === "Escape" && open) { event.preventDefault(); hide(); trigger.current?.focus(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      requestAnimationFrame(() => focusOption(event.key === "ArrowDown" ? 1 : -1));
    }
  }}>
    <button
      ref={trigger}
      type="button"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={id}
      onClick={() => open ? hide() : show()}
      className={`flex w-full items-center gap-2 rounded-xl border bg-white text-left text-[#20263A] transition ${size === "md" ? "h-10 px-3 text-sm font-medium" : "py-2 pl-2.5 pr-2 text-xs font-semibold sm:py-1.5"} ${open ? "border-[#7357FF]" : "border-[#E5EAF4] hover:border-[#D7CCFF]"}`}
    >
      <span className="min-w-0 flex-1 truncate">{current?.[1] ?? ""}</span>
      <ChevronDown size={14} aria-hidden="true" className={`shrink-0 text-[#8A94A6] transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
    <div id={id} {...popupProps} role="listbox" aria-label={label} className="overflow-y-auto rounded-xl border border-[#E5EAF4] bg-white p-1 shadow-xl">
      {options.map(([option, text]) => {
        const selected = option === value;
        return <button
          key={option}
          type="button"
          role="option"
          aria-selected={selected}
          onClick={() => choose(option)}
          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left ${size === "md" ? "text-sm" : "text-xs"} transition-colors focus-visible:bg-[#F1F4FF] focus-visible:outline-none ${selected ? "bg-[#EEE9FF] font-semibold text-[#7357FF]" : "text-[#475467] hover:bg-[#F7F9FF]"}`}
        >
          <span className="min-w-0 flex-1 truncate">{text}</span>
          {selected && <Check size={14} aria-hidden="true" className="shrink-0" />}
        </button>;
      })}
    </div>
  </div>;
}
