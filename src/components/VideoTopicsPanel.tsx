"use client";

import Image from "next/image";
import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, RefreshCw, Tags } from "lucide-react";
import { getTopicOverview, listTopicVideos } from "@/app/actions/topicActions";
import ChannelPicker from "@/components/ChannelPicker";
import { Bone } from "@/components/Skeleton";
import { useLoadMore } from "@/lib/useLoadMore";

// Tag rows shown before scrolling loads more.
const ROW_STEP = 30;

type Overview = Awaited<ReturnType<typeof getTopicOverview>>;
type TopicVideo = Awaited<ReturnType<typeof listTopicVideos>>[number];
type PanelChannel = { id: string; title: string; logo_url: string | null };

const RANGES = [
  { months: 1, label: "1 tháng" },
  { months: 3, label: "3 tháng" },
  { months: 6, label: "6 tháng" },
  { months: 12, label: "12 tháng" },
  { months: 0, label: "Tất cả" },
];

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("vi-VN");

function errorMessage(error: unknown) {
  return error instanceof Error && error.message.length < 240 && !/Prisma|invocation|__TURBOPACK__/.test(error.message)
    ? error.message : "Không tải được dữ liệu chủ đề. Vui lòng thử lại.";
}

function TagVideos({ groupId, channelId, months, tag }: { groupId: string; channelId?: string; months: number; tag: string }) {
  const [videos, setVideos] = useState<TopicVideo[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    listTopicVideos({ groupId, channelId, months, tag, limit: 8 })
      .then(value => { if (!cancelled) setVideos(value); })
      .catch(err => { if (!cancelled) setError(errorMessage(err)); });
    return () => { cancelled = true; };
  }, [groupId, channelId, months, tag]);
  if (error) return <p className="text-xs text-rose-600">{error}</p>;
  if (!videos) {
    return (
      <ul className="grid gap-2 sm:grid-cols-2" aria-busy="true" aria-label="Đang tải video">
        {Array.from({ length: 4 }, (_, item) => (
          <li key={item} className="flex gap-3 rounded-xl border border-[#E5EAF4] bg-white p-2" aria-hidden="true">
            <Bone className="aspect-video w-28 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-1.5"><Bone className="h-3 w-11/12" /><Bone className="h-3 w-2/3" /><Bone className="h-3 w-1/2" /></div>
          </li>
        ))}
      </ul>
    );
  }
  if (!videos.length) return <p className="text-xs text-[#667085]">Không có video.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {videos.map(video => (
        <li key={video.id}>
          <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer"
            className="group flex gap-3 rounded-xl border border-[#E5EAF4] bg-white p-2 transition-colors hover:border-[#D7CCFF]">
            <div className="relative aspect-video w-28 shrink-0 self-start overflow-hidden rounded-lg bg-[#F1F4FF]">
              {video.thumbnail && <Image src={video.thumbnail} alt="" fill sizes="112px" className="object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-xs font-semibold text-[#20263A] group-hover:text-[#7357FF]">{video.title}</p>
              <p className="mt-1 text-[12px] text-[#667085]">
                {compact.format(Number(video.viewCount))} view · {video.channel.title}
              </p>
              <p className="mt-1 flex flex-wrap gap-1">
                {video.topicTags.map(t => (
                  <span key={t.tag} className={`rounded-md px-1.5 py-0.5 text-[12px] font-medium ${t.tag === tag ? "bg-[#EEE9FF] text-[#7357FF]" : "bg-[#F1F4FF] text-[#475467]"}`}>{t.label}</span>
                ))}
              </p>
            </div>
            <ExternalLink size={13} className="mt-0.5 shrink-0 text-[#98A2B3]" />
          </a>
        </li>
      ))}
    </ul>
  );
}

// Analysis runs automatically in the worker; this tab only shows the tag ranking.
export default function VideoTopicsPanel({ channels, groupId }: { channels: PanelChannel[]; groupId: string }) {
  const [months, setMonths] = useState(6);
  const [channelId, setChannelId] = useState<string>("");
  const [refreshTick, setRefreshTick] = useState(0);
  const filterKey = `${groupId}|${channelId}|${months}`;
  const [result, setResult] = useState<{ key: string; data: Overview | null; error: string } | null>(null);
  // The expanded row belongs to one filter; changing the filter collapses it.
  const [expandedState, setExpandedState] = useState<{ view: string; tag: string } | null>(null);
  const expanded = expandedState?.view === filterKey ? expandedState.tag : null;
  const loading = result?.key !== filterKey;
  const data = result?.data ?? null;
  const error = result?.error ?? "";

  useEffect(() => {
    let cancelled = false;
    const key = `${groupId}|${channelId}|${months}`;
    getTopicOverview({ groupId, channelId: channelId || undefined, months })
      .then(value => { if (!cancelled) setResult({ key, data: value, error: "" }); })
      .catch(err => { if (!cancelled) setResult(prev => ({ key, data: prev?.key === key ? prev.data : null, error: errorMessage(err) })); });
    return () => { cancelled = true; };
  }, [groupId, channelId, months, refreshTick]);
  const refresh = useCallback(() => setRefreshTick(tick => tick + 1), []);

  const tags = loading ? [] : data?.tags ?? [];
  // The ranking shows its first rows, then more as the user scrolls.
  const [shown, setShown] = useState({ key: "", count: ROW_STEP });
  const visible = shown.key === filterKey ? shown.count : ROW_STEP;
  const more = visible < tags.length;
  const sentinel = useLoadMore<HTMLTableRowElement>(() => setShown({ key: filterKey, count: visible + ROW_STEP }), more);
  const maxViews = Math.max(1, ...tags.map(t => t.views));

  return (
    <section className="rounded-2xl border border-[#E5EAF4] bg-white shadow-[0_2px_8px_rgba(32,38,58,0.03)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAF4] px-5 py-4">
        <div className="flex items-center gap-2">
          <Tags size={18} className="text-[#7357FF]" />
          <h2 className="text-sm font-bold text-[#20263A]">Xếp hạng tag theo view</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full min-w-0 sm:w-72">
            <ChannelPicker channels={channels} selected={channels.find(channel => channel.id === channelId) ?? null}
              onSelect={setChannelId} label="Chọn phạm vi kênh" allLabel={`Toàn nhóm (${channels.length} kênh)`} />
          </div>
          <div className="flex flex-1 rounded-xl bg-[#F1F4FF] p-0.5 sm:flex-none" role="group" aria-label="Khoảng thời gian đăng video">
            {RANGES.map(range => (
              <button key={range.months} type="button" onClick={() => setMonths(range.months)} aria-pressed={months === range.months}
                className={`flex-1 whitespace-nowrap rounded-[10px] px-2 py-1.5 text-xs font-semibold transition-colors sm:flex-none sm:px-2.5 ${months === range.months ? "bg-white text-[#7357FF] shadow-xs" : "text-[#667085] hover:text-[#20263A]"}`}>
                {range.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={refresh} title="Tải lại" aria-label="Tải lại thống kê"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5EAF4] text-[#667085] hover:border-[#D7CCFF] hover:text-[#7357FF]">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {error && <p role="alert" className="mx-5 mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}

      <div className="p-5">
        {!loading && data && !tags.length ? (
          <div className="rounded-xl border border-dashed border-[#D7CCFF] bg-[#FAFBFF] p-8 text-center">
            <p className="text-sm font-semibold text-[#20263A]">Chưa có tag nào trong khoảng này</p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5EAF4] text-[12px] uppercase tracking-wide text-[#8A94A6]">
                <th className="w-12 py-2 pl-1 font-semibold">Hạng</th>
                <th className="py-2 font-semibold">Tag</th>
                <th className="w-[45%] py-2 pr-1 text-right font-semibold">Tổng view</th>
              </tr>
            </thead>
            <tbody>
              {loading && !error && Array.from({ length: 10 }, (_, row) => (
                <tr key={`skeleton-${row}`} className="border-b border-[#F1F4FF]" aria-hidden="true">
                  <td className="py-3 pl-1"><Bone className="h-3 w-5" /></td>
                  <td className="py-3"><Bone className={`h-3.5 ${["w-40", "w-28", "w-36"][row % 3]}`} /></td>
                  <td className="py-3 pr-1"><div className="flex items-center gap-3"><Bone className="h-2 flex-1 rounded-full" /><Bone className="h-3.5 w-12" /></div></td>
                </tr>
              ))}
              {tags.slice(0, visible).map((t, index) => {
                const open = expanded === t.tag;
                return (
                  <Fragment key={t.tag}>
                    <tr onClick={() => setExpandedState(open ? null : { view: filterKey, tag: t.tag })} aria-expanded={open}
                      title={`${full.format(t.views)} view · ${full.format(t.videos)} video`}
                      className={`cursor-pointer border-b border-[#F1F4FF] transition-colors hover:bg-[#FAFBFF] ${open ? "bg-[#FAFBFF]" : ""}`}>
                      <td className="py-2.5 pl-1 font-bold text-[#98A2B3]">{index + 1}</td>
                      <td className="py-2.5 font-semibold text-[#20263A]">
                        <span className="inline-flex items-center gap-1">{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{t.label}</span>
                      </td>
                      <td className="py-2.5 pr-1">
                        <div className="flex items-center gap-3">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F1F4FF]">
                            <div className="h-full rounded-full bg-[#7357FF]" style={{ width: `${(t.views / maxViews) * 100}%` }} />
                          </div>
                          <span className="w-16 text-right font-semibold text-[#20263A]">{compact.format(t.views)}</span>
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="border-b border-[#E5EAF4] bg-[#FAFBFF]">
                        <td colSpan={3} className="px-3 pb-4 pt-2">
                          <TagVideos groupId={groupId} channelId={channelId || undefined} months={months} tag={t.tag} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {more && <tr ref={sentinel} aria-hidden="true"><td colSpan={3} className="py-3"><Bone className="h-3.5 w-1/2" /></td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
