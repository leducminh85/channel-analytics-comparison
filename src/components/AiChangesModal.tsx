"use client";

import Image from "next/image";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, Sparkles, Undo2, X } from "lucide-react";
import { listAiChanges, undoAiChanges } from "@/app/actions/groupTagActions";
import ConfirmModal from "@/components/ConfirmModal";
import { Bone } from "@/components/Skeleton";

type Changes = Awaited<ReturnType<typeof listAiChanges>>;
type Change = Changes["changes"][number];

const keyOf = (change: { tagId: string; videoId: string }) => `${change.tagId}|${change.videoId}`;
const nightLabel = (day: string) => {
  const [, month, date] = day.split("-");
  return `Đêm ${date}/${month}`;
};

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Có lỗi, thử lại sau.";
}

/** What the night review added to or took out of the group's topics, with undo per video or for the whole night. */
export default function AiChangesModal({ groupId, onClose, onChanged }: { groupId: string; onClose: () => void; onChanged: () => void }) {
  const titleId = useId();
  const [day, setDay] = useState<string | undefined>(undefined);
  const [data, setData] = useState<Changes | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [confirmAll, setConfirmAll] = useState(false);
  const [undoingAll, setUndoingAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listAiChanges({ groupId, day })
      .then(value => { if (!cancelled) setData(value); })
      .catch(err => { if (!cancelled) setError(errorMessage(err)); });
    return () => { cancelled = true; };
  }, [groupId, day]);

  useEffect(() => {
    if (confirmAll) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmAll, onClose]);

  const changes = data?.changes ?? [];
  const nightCount = data?.days.find(item => item.day === data.day)?.count ?? 0;
  const groups = changes.reduce<{ tagId: string; tagName: string; items: Change[] }[]>((list, change) => {
    const last = list[list.length - 1];
    if (last?.tagId === change.tagId) last.items.push(change);
    else list.push({ tagId: change.tagId, tagName: change.tagName, items: [change] });
    return list;
  }, []);

  /** Drops undone changes from the list and from the night's count. */
  const forget = (gone: Set<string> | "all") => setData(prev => {
    if (!prev?.day) return prev;
    const left = gone === "all" ? [] : prev.changes.filter(change => !gone.has(keyOf(change)));
    const removed = gone === "all" ? (prev.days.find(item => item.day === prev.day)?.count ?? 0) : prev.changes.length - left.length;
    const days = prev.days.map(item => item.day === prev.day ? { ...item, count: item.count - removed } : item).filter(item => item.count > 0);
    return { ...prev, days, changes: left };
  });

  /** After the shown night is emptied, the next night with changes opens. */
  const openNext = () => {
    const next = data?.days.find(item => item.day !== data.day)?.day;
    if (!next) return false;
    setData(null);
    setDay(next);
    return true;
  };

  const undoOne = async (change: Change) => {
    const key = keyOf(change);
    setError("");
    setBusy(prev => new Set(prev).add(key));
    try {
      await undoAiChanges({ groupId, pairs: [{ tagId: change.tagId, videoId: change.videoId }] });
      if (nightCount > 1 || !openNext()) forget(new Set([key]));
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(prev => { const next = new Set(prev); next.delete(key); return next; });
    }
  };

  const undoAll = async () => {
    if (!data?.day) return;
    setUndoingAll(true);
    setError("");
    try {
      await undoAiChanges({ groupId, day: data.day });
      if (!openNext()) forget("all");
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUndoingAll(false);
      setConfirmAll(false);
    }
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[85vh] sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-[#E5EAF4] px-4 py-4 sm:px-5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEE9FF] text-[#7357FF]"><Sparkles size={18} /></span>
          <div className="min-w-0 flex-1 self-center">
            <h3 id={titleId} className="text-base font-bold text-[#20263A]">Thay đổi của AI</h3>
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X size={16} />
          </button>
        </div>

        {data && data.days.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E5EAF4] bg-[#FAFBFF] px-4 py-2.5 sm:px-5">
            {data.days.length > 1 ? (
              <select aria-label="Chọn đêm" value={data.day ?? ""} onChange={event => { setData(null); setDay(event.target.value); }}
                className="h-10 rounded-xl border border-[#E5EAF4] bg-white px-2 text-sm text-[#20263A] outline-none focus:border-[#B9A9FF] sm:h-8 sm:text-xs">
                {data.days.map(item => <option key={item.day} value={item.day}>{nightLabel(item.day)} · {item.count} video</option>)}
              </select>
            ) : (
              <span className="text-xs font-semibold text-[#475467]">{data.day && nightLabel(data.day)} · {nightCount} video</span>
            )}
            <button type="button" onClick={() => setConfirmAll(true)} disabled={!nightCount}
              className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#E5EAF4] bg-white px-3 text-sm font-semibold text-[#20263A] hover:border-[#D7CCFF] hover:text-[#7357FF] disabled:opacity-50 sm:h-8 sm:text-xs">
              <Undo2 size={14} /> Hoàn tác tất cả
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 sm:px-5">
          {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
          {!data && !error && (
            <ul className="mt-3 space-y-2" aria-hidden="true">
              {Array.from({ length: 4 }, (_, item) => (
                <li key={item} className="flex gap-3"><Bone className="aspect-video w-20 shrink-0 rounded-lg" /><div className="flex-1 space-y-1.5"><Bone className="h-3 w-11/12" /><Bone className="h-3 w-1/2" /></div></li>
              ))}
            </ul>
          )}
          {data && !changes.length && (
            <p className="py-8 text-center text-sm text-[#667085]">Không còn thay đổi nào của AI cần xem.</p>
          )}
          {groups.map(group => (
            <section key={group.tagId} className="mb-2 last:mb-0">
              <h4 className="sticky top-0 z-10 -mx-4 mb-1.5 bg-white px-4 pb-1.5 pt-3 text-xs sm:-mx-5 sm:px-5 font-bold text-[#20263A]">
                {group.tagName} <span className="font-medium text-[#98A2B3]">· {group.items.length}</span>
              </h4>
              <ul className="space-y-1.5">
                {group.items.map(change => {
                  const key = keyOf(change);
                  return (
                    <li key={key} className="flex items-center gap-3 rounded-xl border border-[#E5EAF4] p-2">
                      <a href={`https://www.youtube.com/watch?v=${change.videoId}`} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true"
                        className="relative hidden aspect-video w-20 shrink-0 overflow-hidden rounded-lg bg-[#F1F4FF] min-[420px]:block">
                        {change.thumbnail && <Image src={change.thumbnail} alt="" fill sizes="80px" className="object-cover" />}
                      </a>
                      <div className="min-w-0 flex-1">
                        <a href={`https://www.youtube.com/watch?v=${change.videoId}`} target="_blank" rel="noopener noreferrer"
                          className="line-clamp-2 text-[13px] font-semibold leading-snug text-[#20263A] hover:text-[#7357FF] sm:text-xs">{change.title}</a>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[#667085]">
                          {change.added ? (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700"><Plus size={11} />Đã thêm vào</span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700"><Minus size={11} />Đã gỡ ra</span>
                          )}
                          <span className="min-w-0 truncate">{change.channelTitle}</span>
                        </p>
                      </div>
                      <button type="button" onClick={() => void undoOne(change)} disabled={busy.has(key) || undoingAll}
                        aria-label={`Hoàn tác: ${change.added ? "bỏ" : "đưa lại"} video ${change.title} ${change.added ? "khỏi" : "vào"} ${change.tagName}`}
                        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#E5EAF4] px-2.5 text-sm font-semibold text-[#475467] hover:border-[#D7CCFF] hover:text-[#7357FF] disabled:opacity-50 sm:h-8 sm:text-xs">
                        <Undo2 size={13} /><span className="hidden min-[380px]:inline">{busy.has(key) ? "Đang…" : "Hoàn tác"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {data && changes.length > 0 && nightCount > changes.length && (
            <p className="pb-2 text-center text-xs text-[#98A2B3]">Đang hiện {changes.length} / {nightCount} video. “Hoàn tác tất cả” áp dụng cho cả đêm.</p>
          )}
        </div>
      </div>
      <ConfirmModal
        isOpen={confirmAll}
        onClose={() => setConfirmAll(false)}
        onConfirm={() => void undoAll()}
        isLoading={undoingAll}
        isDestructive={false}
        title="Hoàn tác tất cả"
        description={`Trả ${nightCount} video của ${data?.day ? nightLabel(data.day).toLowerCase() : "đêm này"} về như trước khi AI xem?`}
        confirmText="Hoàn tác"
        cancelText="Huỷ"
      />
    </div>,
    document.body,
  );
}
