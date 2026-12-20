"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Loader2 } from "lucide-react";
import { getChannelSetup, type ChannelSetup } from "@/app/actions/channelSetupActions";

const number = new Intl.NumberFormat("vi-VN");
const SHOWN = 4;

function describe(channel: ChannelSetup) {
  if (channel.step === "waiting") return "Đang chờ đến lượt";
  if (channel.step === "videos") return `Đang tải danh sách video, đã có ${number.format(channel.videos)}`;
  if (channel.step === "retry") return "Chưa lấy được dữ liệu, hệ thống sẽ tự thử lại";
  return "Video đã xong, đang lấy số liệu tăng trưởng";
}

/** Follows channels whose first data is still coming, and reloads the page's numbers when a step finishes. */
export function useChannelSetup(groupId: string, channelIds: string) {
  const router = useRouter();
  const [setup, setSetup] = useState<ChannelSetup[]>([]);
  const last = useRef("");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let next: ChannelSetup[] | null = null;
      try {
        if (!document.hidden) next = await getChannelSetup(groupId);
      } catch { /* shown again on the next poll */ }
      if (cancelled) return;
      if (next) {
        setSetup(next);
        // A channel moving to its last step or leaving the list has new numbers to show.
        const steps = next.map(channel => `${channel.id}:${channel.step === "stats"}`).join();
        if (last.current && steps !== last.current) router.refresh();
        last.current = steps;
        if (!next.length) return;
      }
      timer = setTimeout(poll, next?.every(channel => channel.step === "retry") ? 30000 : 4000);
    }
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [groupId, channelIds, router]);

  return setup;
}

export default function ChannelSetupStatus({ setup }: { setup: ChannelSetup[] }) {
  if (!setup.length) return null;
  return (
    <section role="status" className="rounded-2xl border border-[#D7CCFF] bg-[#FAFBFF] px-4 py-3">
      <p className="text-sm font-bold text-[#20263A]">Đang lấy dữ liệu cho {setup.length} kênh mới</p>
      <p className="mt-0.5 text-xs text-[#667085]">Bạn cứ dùng tiếp hoặc rời trang, số liệu sẽ tự hiện khi xong.</p>
      <ul className="mt-2 space-y-1.5">
        {setup.slice(0, SHOWN).map(channel => (
          <li key={channel.id} className="flex items-start gap-2 text-xs text-[#475467]">
            {channel.step === "waiting" || channel.step === "retry"
              ? <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#98A2B3]" aria-hidden="true" />
              : <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#7357FF]" aria-hidden="true" />}
            <span className="min-w-0 break-words"><b className="font-semibold text-[#20263A]">{channel.title}</b>: {describe(channel)}</span>
          </li>
        ))}
      </ul>
      {setup.length > SHOWN && <p className="mt-1.5 text-xs text-[#667085]">và {setup.length - SHOWN} kênh khác</p>}
    </section>
  );
}
