"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, ExternalLink, Pencil, Plus, RefreshCw, Tags, Trash2, X } from "lucide-react";
import {
  createGroupTag,
  deleteGroupTag,
  getGroupTagOverview,
  listGroupTagVideos,
  setVideoTag,
  updateGroupTag,
} from "@/app/actions/groupTagActions";
import ChannelPicker from "@/components/ChannelPicker";
import { Bone } from "@/components/Skeleton";
import { useLoadMore } from "@/lib/useLoadMore";

type Overview = Awaited<ReturnType<typeof getGroupTagOverview>>;
type TagVideo = Awaited<ReturnType<typeof listGroupTagVideos>>["videos"][number];
type PanelChannel = { id: string; title: string; logo_url: string | null };
type TagRef = { id: string; name: string };
type Filter = { groupId: string; channelId?: string; months: number };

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
    ? error.message : "Không tải được dữ liệu. Vui lòng thử lại.";
}

// 16px text on phones: iOS zooms the page when a smaller field gets focus.
const inputClass = "h-11 w-full rounded-xl border border-[#E5EAF4] bg-white px-3 text-base sm:h-9 sm:text-sm text-[#20263A] outline-none placeholder:text-[#98A2B3] focus:border-[#B9A9FF] focus:ring-2 focus:ring-[#EEE9FF]";

/** Name + meaning inputs, used to add a tag and to edit one. Enter in either field submits. */
function TagForm({ initial, busyLabel, submitLabel, onSubmit, onCancel }: {
  initial?: { name: string; description: string };
  busyLabel: string;
  submitLabel: string;
  onSubmit: (value: { name: string; description: string; force?: boolean }) => Promise<string | null | void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [similarTo, setSimilarTo] = useState<string | null>(null);

  const submit = async (force = false) => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const similar = await onSubmit({ name, description, force });
      if (similar) { setSimilarTo(similar); return; }
      setSimilarTo(null);
      if (!initial) { setName(""); setDescription(""); }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const onFormSubmit = (event: FormEvent) => { event.preventDefault(); void submit(); };

  return (
    <form onSubmit={onFormSubmit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={name} onChange={event => { setName(event.target.value); setSimilarTo(null); }} maxLength={60} autoFocus={Boolean(initial)}
          placeholder="Nhập chủ đề" aria-label="Chủ đề" className={`${inputClass} sm:w-56`} disabled={busy} />
        <input value={description} onChange={event => { setDescription(event.target.value); setSimilarTo(null); }} maxLength={300}
          placeholder="Mô tả" aria-label="Mô tả chủ đề" className={`${inputClass} sm:flex-1`} disabled={busy} />
        <div className="flex gap-2">
          <button type="submit" disabled={busy || !name.trim()}
            className="flex h-11 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#7357FF] px-3.5 text-sm font-semibold sm:h-9 sm:flex-none sm:text-xs text-white hover:bg-[#6042EC] disabled:opacity-50">
            {busy ? <RefreshCw size={14} className="animate-spin" /> : initial ? <Check size={14} /> : <Plus size={14} />}
            {busy ? busyLabel : submitLabel}
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy}
              className="h-11 shrink-0 rounded-xl border border-[#E5EAF4] px-5 text-sm font-semibold sm:h-9 sm:px-3 sm:text-xs text-[#667085] hover:text-[#20263A]">Huỷ</button>
          )}
        </div>
      </div>
      {similarTo && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <span>Chủ đề này gần nghĩa với “{similarTo}”, video sẽ bị chia lẫn giữa hai chủ đề.</span>
          <button type="button" onClick={() => void submit(true)} className="py-2 font-semibold underline sm:py-0">Vẫn lưu</button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
    </form>
  );
}

/** Tag chips of one video; the owner can take it out of a tag or put it in another one. */
function VideoTags({ video, tags, canEdit, onToggle }: {
  video: TagVideo; tags: TagRef[]; canEdit: boolean; onToggle: (tagId: string, on: boolean) => void;
}) {
  const missing = tags.filter(tag => !video.tags.some(own => own.id === tag.id));
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 sm:gap-1">
      {video.tags.map(tag => (
        <span key={tag.id} className="inline-flex items-center gap-0.5 max-w-full rounded-md bg-[#EEE9FF] px-1.5 py-0.5 text-[12px] font-medium text-[#5B3FE0]">
          <span className="min-w-0 break-words">{tag.name}</span>
          {canEdit && (
            <button type="button" onClick={() => onToggle(tag.id, false)}
              aria-label={`Bỏ video khỏi chủ đề ${tag.name}`} title="Bỏ khỏi chủ đề" className="-my-0.5 -mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded hover:bg-[#D7CCFF] sm:m-0 sm:h-auto sm:w-auto">
              <X className="h-3.5 w-3.5 sm:h-[11px] sm:w-[11px]" />
            </button>
          )}
        </span>
      ))}
      {canEdit && missing.length > 0 && (
        // The select lies invisibly over the label: a small button to look at, native picker and 16px text underneath.
        <span className="relative inline-flex h-9 items-center rounded-md border border-dashed border-[#D7CCFF] bg-white px-2 text-[12px] text-[#667085] focus-within:ring-2 focus-within:ring-[#B9A9FF] hover:text-[#7357FF] sm:h-6 sm:px-1.5">
          + Chủ đề
          <select value="" aria-label="Thêm video vào chủ đề" onChange={event => { if (event.target.value) onToggle(event.target.value, true); }}
            className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0 sm:text-xs">
            <option value="">Chọn chủ đề</option>
            {missing.map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
        </span>
      )}
    </div>
  );
}

function VideoSkeleton({ count = 4 }: { count?: number }) {
  return Array.from({ length: count }, (_, item) => (
    <li key={`skeleton-${item}`} className="flex gap-3 rounded-xl border border-[#E5EAF4] bg-white p-2" aria-hidden="true">
      <Bone className="aspect-video w-28 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1 space-y-1.5"><Bone className="h-3 w-11/12" /><Bone className="h-3 w-2/3" /><Bone className="h-4 w-1/3" /></div>
    </li>
  ));
}

/** Videos of one tag (or of none), loaded a page at a time as the list scrolls. */
function TagVideos({ filter, tagId, tags, canEdit, onChanged }: {
  filter: Filter; tagId: string; tags: TagRef[]; canEdit: boolean; onChanged: () => void;
}) {
  const [videos, setVideos] = useState<TagVideo[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback((offset: number) => {
    setLoading(true);
    listGroupTagVideos({ ...filter, tagId, offset })
      .then(page => {
        setVideos(prev => offset ? [...prev, ...page.videos.filter(video => !prev.some(old => old.id === video.id))] : page.videos);
        setHasMore(page.hasMore);
      })
      .catch(err => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [filter, tagId]);

  useEffect(() => {
    let cancelled = false;
    listGroupTagVideos({ ...filter, tagId, offset: 0 })
      .then(page => { if (!cancelled) { setVideos(page.videos); setHasMore(page.hasMore); } })
      .catch(err => { if (!cancelled) setError(errorMessage(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filter, tagId]);

  const sentinel = useLoadMore<HTMLLIElement>(() => { if (!loading) load(videos.length); }, hasMore && !loading && !error);

  const toggle = async (video: TagVideo, changeId: string, on: boolean) => {
    const tag = tags.find(item => item.id === changeId);
    if (!tag) return;
    // Show the change at once; a video taken out of the open tag leaves this list.
    setVideos(prev => prev
      .map(item => item.id !== video.id ? item : { ...item, tags: on ? [...item.tags, { id: tag.id, name: tag.name, manual: true }] : item.tags.filter(own => own.id !== changeId) })
      .filter(item => item.id !== video.id || (tagId === "other" ? item.tags.length === 0 : item.tags.some(own => own.id === tagId))));
    try {
      await setVideoTag({ groupId: filter.groupId, tagId: changeId, videoId: video.id, on });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (error) return <p className="text-xs text-rose-600">{error}</p>;
  if (!loading && !videos.length) return <p className="text-xs text-[#667085]">Không có video.</p>;
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {videos.map(video => (
        <li key={video.id} className="group flex gap-3 rounded-xl border border-[#E5EAF4] bg-white p-2 transition-colors hover:border-[#D7CCFF]">
          <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true"
            className="relative aspect-video w-28 shrink-0 self-start overflow-hidden rounded-lg bg-[#F1F4FF]">
            {video.thumbnail && <Image src={video.thumbnail} alt="" fill sizes="112px" className="object-cover" />}
          </a>
          <div className="min-w-0 flex-1">
            <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer" className="block">
              <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-[#20263A] group-hover:text-[#7357FF] sm:text-xs">{video.title}</p>
              <p className="mt-1 break-words text-[12px] text-[#667085]">{compact.format(Number(video.viewCount))} view · {video.channelTitle}</p>
            </a>
            <VideoTags video={video} tags={tags} canEdit={canEdit} onToggle={(changeId, on) => void toggle(video, changeId, on)} />
          </div>
          <ExternalLink size={13} aria-hidden="true" className="mt-0.5 hidden shrink-0 text-[#98A2B3] sm:block" />
        </li>
      ))}
      {loading && <VideoSkeleton count={videos.length ? 2 : 4} />}
      {hasMore && !loading && <li ref={sentinel} aria-hidden="true" className="h-1 sm:col-span-2" />}
    </ul>
  );
}

// Phones: name + views on the first line, bar + video count on the second. Wider screens: four columns.
const rowGrid = "grid min-w-0 flex-1 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[3rem_minmax(0,1fr)_5rem_38%] sm:gap-x-0";
const actionsWidth = "w-20 sm:w-16";
const iconButton = "flex h-10 w-10 items-center justify-center rounded-lg text-[#98A2B3] sm:h-8 sm:w-8";

/** One topic (or "Khác") with its bar; tapping it opens its videos right below. */
function TopicRow({ rank, name, title, videos, views, share, muted, pending, open, onToggle, actions, children }: {
  rank?: number; name: string; title?: string; videos: number; views: number; share: number; muted?: boolean; pending?: boolean;
  open: boolean; onToggle: () => void; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <li className="border-b border-[#F1F4FF]">
      {/* Stays in view while its long video list scrolls, so it can always be closed again. */}
      <div className={`flex items-center transition-colors hover:bg-[#FAFBFF] ${open ? "sticky top-14 z-10 bg-[#FAFBFF] lg:top-0" : ""}`}>
        <button type="button" onClick={onToggle} aria-expanded={open} title={title}
          className={`${rowGrid} rounded-lg py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-[#7357FF] sm:py-2.5 sm:text-xs ${muted ? "text-[#667085]" : "text-[#20263A]"}`}>
          <span className="pl-1 font-bold text-[#98A2B3]">{rank}</span>
          <span className="flex min-w-0 items-center gap-1.5 font-semibold">
            {open ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />}
            <span className="min-w-0 break-words">{name}</span>
            {pending && <span className="shrink-0 rounded-md bg-[#F1F4FF] px-1.5 py-0.5 text-[12px] font-medium text-[#667085]">Đang chia…</span>}
          </span>
          <span className="col-start-3 row-start-2 text-right text-[12px] text-[#667085] sm:col-start-auto sm:row-start-auto sm:text-xs sm:font-semibold sm:text-[#475467]">
            {full.format(videos)}<span className="sm:hidden"> video</span>
          </span>
          <span className="contents sm:flex sm:items-center sm:gap-3 sm:pl-3 sm:pr-1">
            <span className="col-start-2 row-start-2 block h-2 flex-1 overflow-hidden rounded-full bg-[#F1F4FF]">
              <span className={`block h-full rounded-full ${muted ? "bg-[#C9D0DE]" : "bg-[#7357FF]"}`} style={{ width: `${Math.min(1, share) * 100}%` }} />
            </span>
            <span className="col-start-3 row-start-1 text-right font-semibold sm:w-16">{compact.format(views)}<span className="sm:hidden"> view</span></span>
          </span>
        </button>
        {actions}
      </div>
      {open && <div className="bg-[#FAFBFF] pb-4 pt-2 sm:px-3">{children}</div>}
    </li>
  );
}

/** The group's own tags: the owner types them in, videos of the group's channels are sorted into them. */
export default function GroupTagsPanel({ channels, groupId }: { channels: PanelChannel[]; groupId: string }) {
  const [months, setMonths] = useState(0);
  const [channelId, setChannelId] = useState("");
  const [tick, setTick] = useState(0);
  const filterKey = `${groupId}|${channelId}|${months}`;
  const [result, setResult] = useState<{ key: string; data: Overview | null; error: string } | null>(null);
  const [expandedState, setExpandedState] = useState<{ view: string; tag: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const filter = useMemo<Filter>(() => ({ groupId, channelId: channelId || undefined, months }), [groupId, channelId, months]);
  const expanded = expandedState?.view === filterKey ? expandedState.tag : null;
  const loading = result?.key !== filterKey;
  const data = result?.data ?? null;
  const error = result?.error ?? "";
  const refresh = useCallback(() => setTick(value => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    const key = `${groupId}|${channelId}|${months}`;
    getGroupTagOverview({ groupId, channelId: channelId || undefined, months })
      .then(value => { if (!cancelled) setResult({ key, data: value, error: "" }); })
      .catch(err => { if (!cancelled) setResult(prev => ({ key, data: prev?.key === key ? prev.data : null, error: errorMessage(err) })); });
    return () => { cancelled = true; };
  }, [groupId, channelId, months, tick]);

  // While videos are still being prepared, the numbers refresh on their own.
  const working = Boolean(data && (data.scope.embedded < data.scope.videos || data.tags.some(tag => !tag.ready)));
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(refresh, 8000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  const tags = data?.tags ?? [];
  const tagRefs = tags.map(tag => ({ id: tag.id, name: tag.name }));
  const canEdit = Boolean(data?.canEdit);
  const maxViews = Math.max(1, ...tags.map(tag => tag.views));

  const addTag = async (value: { name: string; description: string; force?: boolean }) => {
    const created = await createGroupTag({ groupId, ...value });
    if (!created.created) {
      if (created.error) throw new Error(created.error);
      return created.similarTo ?? null;
    }
    refresh();
    return null;
  };
  const saveTag = (tagId: string) => async (value: { name: string; description: string; force?: boolean }) => {
    const updated = await updateGroupTag({ groupId, tagId, ...value });
    if (!updated.updated) {
      if (updated.error) throw new Error(updated.error);
      return updated.similarTo ?? null;
    }
    setEditing(null);
    refresh();
    return null;
  };
  const removeTag = async (tag: { id: string; name: string }) => {
    if (!window.confirm(`Xoá chủ đề “${tag.name}”? Video vẫn giữ nguyên, chỉ bỏ chủ đề này.`)) return;
    try {
      await deleteGroupTag({ groupId, tagId: tag.id });
      refresh();
    } catch (err) {
      setResult(prev => prev && { ...prev, error: errorMessage(err) });
    }
  };

  const toggleRow = (tag: string) => setExpandedState(expanded === tag ? null : { view: filterKey, tag });
  const videosFor = (tagId: string) => (
    <TagVideos key={`${filterKey}|${tagId}`} filter={filter} tagId={tagId} tags={tagRefs} canEdit={canEdit} onChanged={refresh} />
  );

  return (
    <section className="rounded-2xl border border-[#E5EAF4] bg-white shadow-[0_2px_8px_rgba(32,38,58,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAF4] px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex items-center gap-2">
          <Tags size={18} className="text-[#7357FF]" />
          <h2 className="text-sm font-bold text-[#20263A]">Chủ đề của nhóm</h2>
        </div>
        <button type="button" onClick={refresh} title="Tải lại" aria-label="Tải lại"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5EAF4] text-[#667085] hover:border-[#D7CCFF] hover:text-[#7357FF] sm:order-last sm:h-8 sm:w-8">
          <RefreshCw size={14} />
        </button>
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <div className="w-full min-w-0 sm:w-72">
            <ChannelPicker channels={channels} selected={channels.find(channel => channel.id === channelId) ?? null}
              onSelect={setChannelId} label="Chọn phạm vi kênh" allLabel={`Toàn nhóm (${channels.length} kênh)`} />
          </div>
          <div className="flex w-full rounded-xl bg-[#F1F4FF] p-0.5 sm:w-auto" role="group" aria-label="Khoảng thời gian đăng video">
            {RANGES.map(range => (
              <button key={range.months} type="button" onClick={() => setMonths(range.months)} aria-pressed={months === range.months}
                className={`flex-1 whitespace-nowrap rounded-[10px] px-0.5 py-2.5 min-[360px]:px-1 text-xs font-semibold transition-colors sm:flex-none sm:px-2.5 sm:py-1.5 ${months === range.months ? "bg-white text-[#7357FF] shadow-xs" : "text-[#667085] hover:text-[#20263A]"}`}>
                {range.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="border-b border-[#E5EAF4] px-3 py-3 sm:px-5 sm:py-4">
          <TagForm submitLabel="Thêm chủ đề" busyLabel="Đang chia video…" onSubmit={addTag} />
        </div>
      )}

      {data && data.scope.embedded < data.scope.videos && (
        <div className="flex items-center gap-2 border-b border-[#E5EAF4] bg-[#FAFBFF] px-3 py-2.5 text-xs sm:px-5 text-[#475467]" role="status">
          Đã chuẩn bị {full.format(data.scope.embedded)} / {full.format(data.scope.videos)} video
          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-[#E5EAF4]">
            <span className="block h-full rounded-full bg-[#7357FF]" style={{ width: `${(data.scope.embedded / Math.max(1, data.scope.videos)) * 100}%` }} />
          </span>
        </div>
      )}

      {error && <p role="alert" className="mx-3 mt-3 rounded-xl bg-rose-50 sm:mx-5 sm:mt-4 p-3 text-xs text-rose-700">{error}</p>}

      <div className="px-3 py-2 sm:p-5">
        {!loading && data && !tags.length ? (
          <div className="my-1 rounded-xl border border-dashed border-[#D7CCFF] bg-[#FAFBFF] p-6 text-center sm:my-0 sm:p-8">
            <p className="text-sm font-semibold text-[#20263A]">{canEdit ? "Chưa có chủ đề nào, nhập chủ đề đầu tiên ở trên" : "Chủ nhóm chưa tạo chủ đề nào"}</p>
          </div>
        ) : (
          <>
            <div className="hidden border-b border-[#E5EAF4] text-[12px] font-semibold uppercase tracking-wide text-[#8A94A6] sm:flex" aria-hidden="true">
              <div className={`${rowGrid} py-2`}>
                <span className="pl-1">Hạng</span><span>Chủ đề</span><span className="text-right">Video</span><span className="pr-1 text-right">Tổng view</span>
              </div>
              {canEdit && <span className={actionsWidth} />}
            </div>
            <ul>
              {loading && !error && Array.from({ length: 6 }, (_, row) => (
                <li key={`skeleton-${row}`} className="flex items-center gap-3 border-b border-[#F1F4FF] py-4 sm:py-3" aria-hidden="true">
                  <Bone className="h-3 w-5" /><Bone className={`h-3.5 ${["w-40", "w-28", "w-36"][row % 3]}`} /><Bone className="ml-auto h-3.5 w-14" />
                </li>
              ))}
              {!loading && tags.map((tag, index) => editing === tag.id ? (
                <li key={tag.id} className="border-b border-[#F1F4FF] bg-[#FAFBFF] py-3 sm:px-1">
                  <TagForm initial={{ name: tag.name, description: tag.description }} submitLabel="Lưu" busyLabel="Đang chia lại…"
                    onSubmit={saveTag(tag.id)} onCancel={() => setEditing(null)} />
                </li>
              ) : (
                <TopicRow key={tag.id} rank={index + 1} name={tag.name} videos={tag.videos} views={tag.views} share={tag.views / maxViews}
                  title={[tag.description, `${full.format(tag.views)} view · ${full.format(tag.videos)} video`].filter(Boolean).join(" · ")}
                  pending={!tag.ready} open={expanded === tag.id} onToggle={() => toggleRow(tag.id)}
                  actions={canEdit && (
                    <div className={`flex shrink-0 justify-end ${actionsWidth}`}>
                      <button type="button" onClick={() => setEditing(tag.id)} aria-label={`Sửa chủ đề ${tag.name}`} title="Sửa" className={`${iconButton} hover:bg-[#F1F4FF] hover:text-[#7357FF]`}><Pencil size={14} /></button>
                      <button type="button" onClick={() => void removeTag(tag)} aria-label={`Xoá chủ đề ${tag.name}`} title="Xoá" className={`${iconButton} hover:bg-rose-50 hover:text-rose-600`}><Trash2 size={14} /></button>
                    </div>
                  )}>
                  {videosFor(tag.id)}
                </TopicRow>
              ))}
              {!loading && data && tags.length > 0 && (
                <TopicRow name="Khác" videos={data.other.videos} views={data.other.views} share={data.other.views / maxViews} muted
                  open={expanded === "other"} onToggle={() => toggleRow("other")}
                  actions={canEdit && <div className={`shrink-0 ${actionsWidth}`} />}>
                  {videosFor("other")}
                </TopicRow>
              )}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
