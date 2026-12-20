"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { addChannelsToGroup, dismissImportProblems } from "@/app/actions/channelActions";
import { getAddProgress, type AddProgress } from "@/app/actions/channelSetupActions";

const NOTHING: AddProgress = { waiting: [], handled: 0, total: 0, problems: [], loading: [] };
const label = (link: string) => link.split("/").pop() || link;

/** Follows channels being added to a group, and reloads the page's numbers whenever one gets further. */
export function useAddChannels(groupId: string) {
  const router = useRouter();
  const [progress, setProgress] = useState(NOTHING);
  const [run, setRun] = useState(0);
  const last = useRef<string | null>(null);
  const sending = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let next: AddProgress | null = null;
      try {
        if (!document.hidden) next = await getAddProgress(groupId);
      } catch { /* asked again below */ }
      if (cancelled) return;
      // An answer from before the links were stored would hide the rows already shown for them.
      if (next && !sending.current) {
        setProgress(next);
        // One more channel in the group, or a channel reaching its last step or leaving the list: new numbers to show.
        const state = JSON.stringify([next.handled, next.loading.map(channel => [channel.id, channel.step])]);
        if (last.current !== null && state !== last.current) router.refresh();
        last.current = state;
        if (!next.waiting.length && !next.loading.length) return;
      }
      const slow = next && !next.waiting.length && next.loading.every(channel => channel.retrying);
      timer = setTimeout(poll, slow ? 30000 : next?.waiting.length ? 1500 : 4000);
    }
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [groupId, run, router]);

  // Browsers slow down timers in a background tab: ask at once when the user is back.
  useEffect(() => {
    const back = () => { if (!document.hidden) setRun(value => value + 1); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  /** Shows the links as waiting at once, then hands them to the server. */
  const add = useCallback(async (links: string[]) => {
    setProgress(current => ({
      ...current, problems: [], waiting: [...current.waiting, ...links.map(label)],
      ...(current.waiting.length ? { total: current.total + links.length } : { handled: 0, total: links.length }),
    }));
    sending.current += 1;
    try {
      await addChannelsToGroup(groupId, links);
      last.current = ""; // always reload after a new batch, however fast it was
      setRun(value => value + 1);
    } catch {
      setProgress(current => ({
        ...current, waiting: [], problems: links.map(url => ({ url, label: label(url), message: "chưa gửi được, thử lại", retry: true })),
      }));
    } finally {
      sending.current -= 1;
    }
  }, [groupId]);

  const dismiss = useCallback(() => {
    setProgress(current => ({ ...current, problems: [] }));
    void dismissImportProblems(groupId).catch(() => {});
  }, [groupId]);

  return { progress, add, dismiss };
}

/** Small box at the bottom of the screen, on every tab of the group. */
export default function AddChannelProgress({ progress, onReview, onDismiss }: {
  progress: AddProgress; onReview: () => void; onDismiss: () => void;
}) {
  const loading = progress.loading.filter(channel => !channel.retrying).length;
  const busy = progress.waiting.length ? `Đang thêm ${Math.min(progress.handled + 1, progress.total)}/${progress.total}`
    : loading ? `Đang lấy dữ liệu ${loading} kênh` : "";
  // Problems wait until the whole batch is through, so the box opens on the final list.
  const failed = progress.waiting.length ? 0 : progress.problems.length;
  if (!busy && !failed) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex flex-col gap-2 sm:left-auto sm:items-end" role="status">
      {failed > 0 && (
        <div className="pointer-events-auto flex items-center justify-center gap-1 rounded-xl border border-amber-300 bg-white py-1 pl-4 pr-1 text-sm font-semibold text-amber-900 shadow-lg">
          {failed} link không thêm được
          <button type="button" onClick={onReview} className="h-9 px-2 text-[#7357FF] underline underline-offset-2">Xem</button>
          <button type="button" onClick={onDismiss} aria-label="Bỏ qua" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
      )}
      {busy && (
        <div className="pointer-events-auto flex h-11 items-center justify-center gap-2 rounded-xl border border-[#D7CCFF] bg-white px-4 text-sm font-semibold tabular-nums text-[#5B3FE0] shadow-lg">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{busy}
        </div>
      )}
    </div>
  );
}
