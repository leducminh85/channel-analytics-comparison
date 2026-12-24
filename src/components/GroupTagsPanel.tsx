"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, ExternalLink, Pencil, Plus, RefreshCw, Sparkles, Tags, Trash2, X } from "lucide-react";
import {
  createGroupTag,
  deleteGroupTag,
  getGroupTagOverview,
  listGroupTagVideos,
  setVideoTag,
  updateGroupTag,
} from "@/app/actions/groupTagActions";
import ChannelPicker from "@/components/ChannelPicker";
import AiChangesModal from "@/components/AiChangesModal";
import ConfirmModal from "@/components/ConfirmModal";
import TopicPicker from "@/components/TopicPicker";
import { Bone } from "@/components/Skeleton";
import { useLoadMore } from "@/lib/useLoadMore";

type Overview = Awaited<ReturnType<typeof getGroupTagOverview>>;
type TagVideo = Awaited<ReturnType<typeof listGroupTagVideos>>["videos"][number];
type PanelChannel = { id: string; title: string; logo_url: string | null };
type TagRef = { id: string; name: string };
type Filter = { groupId: string; channelId?: string; months?: number; startDate?: string; endDate?: string };

const RANGES = [
  { months: 1, label: "1 tháng" },
  { months: 3, label: "3 tháng" },
  { months: 6, label: "6 tháng" },
  { months: 0, label: "Tuỳ chỉnh" },
];

/** A day in GMT+7 as yyyy-mm-dd, `monthsBack` months before today. */
function dayString(monthsBack = 0) {
  const day = new Date(Date.now() + 7 * 3600000);
  day.setUTCMonth(day.getUTCMonth() - monthsBack);
  return day.toISOString().slice(0, 10);
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("vi-VN", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

function errorMessage(error: unknown) {
  return error instanceof Error && error.message.length < 240 && !/Prisma|invocation|__TURBOPACK__/.test(error.message)
    ? error.message : "Không tải được dữ liệu. Vui lòng thử lại.";
}

// 16px text on phones: iOS zooms the page when a smaller field gets focus.
const inputClass = "h-11 w-full rounded-xl border border-[#E5EAF4] bg-white px-3 text-base sm:h-9 sm:text-sm text-[#20263A] outline-none placeholder:text-[#98A2B3] focus:border-[#B9A9FF] focus:ring-2 focus:ring-[#EEE9FF]";

const dateClass = "h-11 min-w-0 flex-1 rounded-xl border border-[#E5EAF4] bg-white px-2 text-base text-[#20263A] outline-none focus:border-[#B9A9FF] sm:h-9 sm:flex-none sm:text-xs";

// Vietnamese syllables that are not English words: a name made mostly of them was typed without its accents,
// which the matching cannot read ("san bay" reads as San Francisco, "ban gai" as ban).
const BARE_VIETNAMESE = new Set(("nguoi viet nam cua chong vo gai trai trom cap cu moi nha giau ngheo tre em con chau ong ba bo me "
  + "anh chi hang xom khach cong dan quyen chu bay may xe tau duong pho cho meo ga lon ca cho choi hoc truong thay giao vien "
  + "bac si benh vien canh sat luat su toa an tu toi pham ke lua dao tien vang ban be yeu ghet cuoi khoc ma quy than tien "
  + "dep xau nau com uong ruou bia say dien thoai mua sam lam viec ve sinh").split(" "));
function typedWithoutAccents(name: string) {
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 1 && /^[a-z\s]+$/.test(name.toLowerCase()) && words.filter(word => BARE_VIETNAMESE.has(word)).length * 2 >= words.length;
}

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
      setSimilarTo(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const onFormSubmit = (event: FormEvent) => { event.preventDefault(); void submit(); };

  return (
    <>
    <form onSubmit={onFormSubmit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={name} onChange={event => { setName(event.target.value); }} maxLength={60} autoFocus={Boolean(initial)}
          placeholder="Nhập chủ đề" aria-label="Chủ đề" className={`${inputClass} sm:w-56`} disabled={busy} />
        <input value={description} onChange={event => { setDescription(event.target.value); }} maxLength={300}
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
      {typedWithoutAccents(name) && (
        <p className="text-xs text-amber-700">Gõ tiếng Việt có dấu (ví dụ “sân bay”) hoặc tiếng Anh, để máy hiểu đúng nghĩa.</p>
      )}
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
    </form>
    <ConfirmModal
      isOpen={Boolean(similarTo)}
      onClose={() => setSimilarTo(null)}
      onConfirm={() => void submit(true)}
      isLoading={busy}
      isDestructive={false}
      title="Chủ đề gần nghĩa"
      description={`“${name.trim()}” gần nghĩa với “${similarTo}”, nên một video có thể nằm trong cả hai chủ đề.`}
      confirmText="Vẫn lưu"
      cancelText="Huỷ"
    />
    </>
  );
}

/** Topics of one video. The owner removes them here and adds them in the picker. */
function VideoTags({ video, tags, openTag, canEdit, onToggle, onPicked }: {
  video: TagVideo; tags: TagRef[]; openTag: string; canEdit: boolean;
  onToggle: (tagId: string, on: boolean, picking?: boolean) => void; onPicked: () => void;
}) {
  // The topic whose list is open comes first, so it is never among the hidden ones.
  const own = [...video.tags].sort((a, b) => Number(b.id === openTag) - Number(a.id === openTag));
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 sm:gap-1">
      {own.map(tag => (
        <span key={tag.id} className="inline-flex h-9 min-w-0 max-w-full items-center rounded-md bg-[#EEE9FF] pl-2 text-[12px] font-medium text-[#5B3FE0] sm:h-6 sm:max-w-44 sm:pl-1.5">
          <span title={tag.name} className={`min-w-0 truncate ${canEdit ? "" : "pr-2"}`}>{tag.name}</span>
          {canEdit && (
            <button type="button" onClick={() => onToggle(tag.id, false)} aria-label={`Bỏ video khỏi chủ đề ${tag.name}`} title="Bỏ khỏi chủ đề"
              className="flex h-full w-9 shrink-0 items-center justify-center rounded-r-md hover:bg-[#D7CCFF] sm:w-5">
              <X className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
            </button>
          )}
        </span>
      ))}
      {canEdit && tags.length > 0 && (
        <TopicPicker topics={tags} selected={own.map(tag => tag.id)} onToggle={(tagId, on) => onToggle(tagId, on, true)} onClose={onPicked} />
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
  const [problem, setProblem] = useState("");
  const pickerUsed = useRef(false);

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

  const belongs = useCallback((video: TagVideo) => tagId === "other" ? !video.tags.length : video.tags.some(own => own.id === tagId), [tagId]);
  const toggle = async (video: TagVideo, changeId: string, on: boolean, picking = false) => {
    const tag = tags.find(item => item.id === changeId);
    if (!tag) return;
    setProblem("");
    if (picking) pickerUsed.current = true;
    // Show the change at once. A video that no longer belongs to the open topic leaves its list, but not while its
    // picker is open: the owner may be about to tick more.
    setVideos(prev => prev
      .map(item => item.id !== video.id ? item : { ...item, tags: [...item.tags.filter(own => own.id !== changeId), ...(on ? [{ id: tag.id, name: tag.name, manual: true }] : [])] })
      .filter(item => picking || item.id !== video.id || belongs(item)));
    try {
      await setVideoTag({ groupId: filter.groupId, tagId: changeId, videoId: video.id, on });
      // Fresh numbers can sort the table again; not under an open picker.
      if (!pickerUsed.current) onChanged();
    } catch (err) {
      setProblem(errorMessage(err));
      load(0);
    }
  };

  if (error) return <p className="text-xs text-rose-600">{error}</p>;
  if (!loading && !videos.length) return <p className="text-xs text-[#667085]">Không có video.</p>;
  return (
    <>
    {problem && <p role="alert" className="mb-2 text-xs text-rose-600">{problem}</p>}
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
            <VideoTags video={video} tags={tags} openTag={tagId} canEdit={canEdit}
              onToggle={(changeId, on, picking) => void toggle(video, changeId, on, picking)}
              onPicked={() => {
                if (!pickerUsed.current) return;
                pickerUsed.current = false;
                setVideos(prev => prev.filter(item => item.id !== video.id || belongs(item)));
                onChanged();
              }} />
          </div>
          <ExternalLink size={13} aria-hidden="true" className="mt-0.5 hidden shrink-0 text-[#98A2B3] sm:block" />
        </li>
      ))}
      {loading && <VideoSkeleton count={videos.length ? 2 : 4} />}
      {hasMore && !loading && <li ref={sentinel} aria-hidden="true" className="h-1 sm:col-span-2" />}
    </ul>
    </>
  );
}

type Row = { videos: number; views: number };
type SortKey = "name" | "videos" | "views" | "average";
const COLUMNS: { label: string; sort: SortKey }[] = [
  { label: "Số video", sort: "videos" },
  { label: "% số video", sort: "videos" },
  { label: "Tổng lượt xem", sort: "views" },
  { label: "% lượt xem", sort: "views" },
  { label: "Lượt xem/video", sort: "average" },
];
const average = (row: Row) => row.videos ? row.views / row.videos : 0;

// Phones scroll the numbers sideways under a first column that stays put.
const firstCell = "sticky left-0 z-[1] w-32 min-w-32 max-w-32 pl-3 pr-2 text-left shadow-[1px_0_0_#E5EAF4] sm:w-auto sm:min-w-36 sm:max-w-60 sm:pl-5 sm:shadow-none";
const numberCell = "whitespace-nowrap px-3 text-right tabular-nums sm:px-2.5 lg:px-4";
const iconButton = "flex h-8 w-8 items-center justify-center rounded-lg text-[#98A2B3]";
const mobileButton = "flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5EAF4] bg-white text-[#475467]";

function NumberCells({ row, total }: { row: Row; total: Row }) {
  return [
    full.format(row.videos),
    percent.format(total.videos ? row.videos / total.videos : 0),
    full.format(row.views),
    percent.format(total.views ? row.views / total.views : 0),
    full.format(average(row)),
  ].map((text, index) => <td key={COLUMNS[index].label} className={`${numberCell} py-3`}>{text}</td>);
}

/** A row across the whole table whose content stays as wide as the visible part, however far the table is scrolled. */
function WideRow({ children }: { children: ReactNode }) {
  return (
    <tr className="bg-[#FAFBFF]">
      <td colSpan={COLUMNS.length + 2} className="border-b border-[#F1F4FF] p-0">
        <div className="sticky left-0 w-[100cqw] px-3 py-3 sm:px-5">{children}</div>
      </td>
    </tr>
  );
}

/** One topic (or "Khác"); clicking it opens its videos right below, in a box of their own height. */
function TopicRow({ name, title, row, total, muted, pending, open, onToggle, actions, children }: {
  name: string; title?: string; row: Row; total: Row; muted?: boolean; pending?: boolean;
  open: boolean; onToggle: () => void; actions?: ReactNode; children: ReactNode;
}) {
  const background = open ? "bg-[#FAFBFF]" : "bg-white group-hover:bg-[#FAFBFF]";
  return (
    <>
      <tr onClick={onToggle} title={title}
        className={`group cursor-pointer [&>td]:border-b [&>td]:border-[#F1F4FF] ${open ? "bg-[#FAFBFF]" : "hover:bg-[#FAFBFF]"} ${muted ? "text-[#667085]" : "text-[#20263A]"}`}>
        <td className={`${firstCell} ${background}`}>
          <button type="button" aria-expanded={open} onClick={event => { event.stopPropagation(); onToggle(); }}
            className="flex w-full items-center gap-1.5 rounded-lg py-3 text-left font-semibold focus-visible:outline-2 focus-visible:outline-[#7357FF]">
            {open ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />}
            <span className="line-clamp-2 min-w-0 break-words">{name}</span>
            {pending && <RefreshCw size={12} className="shrink-0 animate-spin text-[#98A2B3]" aria-label="Đang chia video" />}
          </button>
        </td>
        <NumberCells row={row} total={total} />
        <td className="hidden w-20 pr-4 sm:table-cell" onClick={event => event.stopPropagation()}>{actions}</td>
      </tr>
      {open && <WideRow>{children}</WideRow>}
    </>
  );
}

/**
 * The group's own topics: the owner types them in, videos of the group's channels are sorted into them.
 * `adding`: new channels are still bringing in videos, so the numbers keep refreshing.
 */
export default function GroupTagsPanel({ channels, groupId, adding = false }: { channels: PanelChannel[]; groupId: string; adding?: boolean }) {
  const channelKey = channels.map(channel => channel.id).join();
  const [months, setMonths] = useState(1);
  const [dates, setDates] = useState({ start: "", end: "" });
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "views", up: false });
  const [channelId, setChannelId] = useState("");
  const [tick, setTick] = useState(0);
  const { start, end } = dates;
  const badDates = !months && (!start || !end || start > end);
  const [result, setResult] = useState<{ key: string; data: Overview | null; error: string } | null>(null);
  const [expandedState, setExpandedState] = useState<{ view: string; tag: string } | null>(null);
  const [deleting, setDeleting] = useState<TagRef | null>(null);
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const filter = useMemo<Filter>(() => ({ groupId, channelId: channelId || undefined, ...(months ? { months } : { startDate: start, endDate: end }) }),
    [groupId, channelId, months, start, end]);
  const filterKey = JSON.stringify(filter);
  const expanded = expandedState?.view === filterKey ? expandedState.tag : null;
  const loading = !badDates && result?.key !== filterKey;
  const data = result?.data ?? null;
  const error = result?.error ?? "";
  const refresh = useCallback(() => setTick(value => value + 1), []);

  useEffect(() => {
    if (badDates) return;
    let cancelled = false;
    const key = JSON.stringify(filter);
    getGroupTagOverview(filter)
      .then(value => { if (!cancelled) setResult({ key, data: value, error: "" }); })
      .catch(err => { if (!cancelled) setResult(prev => ({ key, data: prev?.key === key ? prev.data : null, error: errorMessage(err) })); });
    return () => { cancelled = true; };
  }, [filter, badDates, tick, channelKey]);

  // While videos are still being prepared, the numbers refresh on their own.
  const working = adding || Boolean(data && (data.scope.embedded < data.scope.videos || data.tags.some(tag => !tag.ready)));
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(refresh, 8000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  const tags = useMemo(() => {
    const value = (tag: Row) => sort.key === "videos" ? tag.videos : sort.key === "average" ? average(tag) : tag.views;
    const sorted = [...(data?.tags ?? [])].sort((a, b) => sort.key === "name" ? a.name.localeCompare(b.name, "vi") : value(a) - value(b));
    return sort.up ? sorted : sorted.reverse();
  }, [data, sort]);
  const total = data?.total ?? { videos: 0, views: 0 };
  const tagRefs = tags.map(tag => ({ id: tag.id, name: tag.name }));
  const canEdit = Boolean(data?.canEdit);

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
  const removeTag = async () => {
    if (!deleting) return;
    setRemoving(true);
    try {
      await deleteGroupTag({ groupId, tagId: deleting.id });
      refresh();
    } catch (err) {
      setResult(prev => prev && { ...prev, error: errorMessage(err) });
    } finally {
      setRemoving(false);
      setDeleting(null);
    }
  };

  const toggleRow = (tag: string) => setExpandedState(expanded === tag ? null : { view: filterKey, tag });
  const videosFor = (tagId: string) => (
    <div className="max-h-[65vh] overflow-y-auto">
      <TagVideos key={`${filterKey}|${tagId}`} filter={filter} tagId={tagId} tags={tagRefs} canEdit={canEdit} onChanged={refresh} />
    </div>
  );

  const chooseRange = (value: number) => {
    if (!value && !start) setDates({ start: dayString(1), end: dayString() });
    setMonths(value);
  };
  const sortBy = (key: SortKey) => setSort(prev => prev.key === key ? { key, up: !prev.up } : { key, up: key === "name" });
  const sortIcon = (key: SortKey) => sort.key === key && (sort.up ? <ArrowUp size={12} /> : <ArrowDown size={12} />);

  return (
    <section className="rounded-2xl border border-[#E5EAF4] bg-white shadow-[0_2px_8px_rgba(32,38,58,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAF4] px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex items-center gap-2">
          <Tags size={18} className="text-[#7357FF]" />
          <h2 className="text-sm font-bold text-[#20263A]">Chủ đề của nhóm</h2>
        </div>
        <div className="flex items-center gap-2">
          {Boolean(data?.aiChanges) && (
            <button type="button" onClick={() => setAiOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#D7CCFF] bg-[#F5F2FF] px-3 text-sm font-semibold text-[#5B3FE0] hover:bg-[#EEE9FF] sm:h-8 sm:text-xs">
              <Sparkles size={14} /> AI đã đổi {full.format(data?.aiChanges ?? 0)} video
            </button>
          )}
          <button type="button" onClick={refresh} title="Tải lại" aria-label="Tải lại"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5EAF4] text-[#667085] hover:border-[#D7CCFF] hover:text-[#7357FF] sm:h-8 sm:w-8">
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <div className="w-full min-w-0 sm:w-72">
            <ChannelPicker channels={channels} selected={channels.find(channel => channel.id === channelId) ?? null}
              onSelect={setChannelId} label="Chọn phạm vi kênh" allLabel={`Toàn nhóm (${channels.length} kênh)`} />
          </div>
          <div className="flex w-full rounded-xl bg-[#F1F4FF] p-0.5 sm:w-auto" role="group" aria-label="Khoảng thời gian đăng video">
            {RANGES.map(range => (
              <button key={range.months} type="button" onClick={() => chooseRange(range.months)} aria-pressed={months === range.months}
                className={`flex-1 whitespace-nowrap rounded-[10px] px-0.5 py-2.5 min-[360px]:px-1 text-xs font-semibold transition-colors sm:flex-none sm:px-2.5 sm:py-1.5 ${months === range.months ? "bg-white text-[#7357FF] shadow-xs" : "text-[#667085] hover:text-[#20263A]"}`}>
                {range.label}
              </button>
            ))}
          </div>
          {!months && (
            <div className="flex w-full items-center gap-2 text-xs text-[#667085] sm:w-auto">
              <input type="date" aria-label="Từ ngày" value={start} max={end || undefined} onChange={event => setDates({ start: event.target.value, end })} className={dateClass} />
              <span>đến</span>
              <input type="date" aria-label="Đến ngày" value={end} min={start || undefined} onChange={event => setDates({ start, end: event.target.value })} className={dateClass} />
            </div>
          )}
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

      {badDates ? (
        <p className="p-5 text-center text-sm text-[#667085]">{start && end ? "Ngày bắt đầu phải trước ngày kết thúc." : "Chọn ngày bắt đầu và ngày kết thúc."}</p>
      ) : !loading && data && !tags.length ? (
        <div className="p-3 sm:p-5">
          <div className="rounded-xl border border-dashed border-[#D7CCFF] bg-[#FAFBFF] p-6 text-center sm:p-8">
            <p className="text-sm font-semibold text-[#20263A]">{canEdit ? "Chưa có chủ đề nào, nhập chủ đề đầu tiên ở trên" : "Chủ nhóm chưa tạo chủ đề nào"}</p>
          </div>
        </div>
      ) : (
        <div className="@container overflow-x-auto" tabIndex={-1}>
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="text-xs text-[#475467] [&>th]:border-b [&>th]:border-[#E5EAF4] [&>th]:bg-[#FAFBFF]">
                <th scope="col" aria-sort={sort.key === "name" ? (sort.up ? "ascending" : "descending") : undefined} className={firstCell}>
                  <button type="button" onClick={() => sortBy("name")} className={`flex items-center gap-1 py-3 font-bold ${sort.key === "name" ? "text-[#7357FF]" : ""}`}>Chủ đề{sortIcon("name")}</button>
                </th>
                {COLUMNS.map(column => (
                  <th key={column.label} scope="col" aria-sort={sort.key === column.sort ? (sort.up ? "ascending" : "descending") : undefined} className={numberCell}>
                    <button type="button" onClick={() => sortBy(column.sort)} className={`inline-flex items-center gap-1 py-3 font-bold ${sort.key === column.sort ? "text-[#7357FF]" : "hover:text-[#20263A]"}`}>
                      {column.label}{!column.label.startsWith("%") && sortIcon(column.sort)}
                    </button>
                  </th>
                ))}
                <th className="hidden sm:table-cell" aria-label="Thao tác" />
              </tr>
            </thead>
            <tbody>
              {loading && !error && Array.from({ length: 6 }, (_, row) => (
                <tr key={`skeleton-${row}`} aria-hidden="true" className="[&>td]:border-b [&>td]:border-[#F1F4FF]">
                  <td className={`${firstCell} bg-white py-3.5`}><Bone className={`h-3.5 ${["w-24", "w-16", "w-20"][row % 3]}`} /></td>
                  {COLUMNS.map(column => <td key={column.label} className={numberCell}><Bone className="ml-auto h-3.5 w-12" /></td>)}
                  <td className="hidden sm:table-cell" />
                </tr>
              ))}
              {!loading && tags.map(tag => editing === tag.id ? (
                <WideRow key={tag.id}>
                  <TagForm initial={{ name: tag.name, description: tag.description }} submitLabel="Lưu" busyLabel="Đang chia lại…"
                    onSubmit={saveTag(tag.id)} onCancel={() => setEditing(null)} />
                </WideRow>
              ) : (
                <TopicRow key={tag.id} name={tag.name} title={tag.description || undefined} row={tag} total={total}
                  pending={!tag.ready} open={expanded === tag.id} onToggle={() => toggleRow(tag.id)}
                  actions={canEdit && (
                    <div className="flex justify-end">
                      <button type="button" onClick={() => setEditing(tag.id)} aria-label={`Sửa chủ đề ${tag.name}`} title="Sửa" className={`${iconButton} hover:bg-[#F1F4FF] hover:text-[#7357FF]`}><Pencil size={14} /></button>
                      <button type="button" onClick={() => setDeleting(tag)} aria-label={`Xoá chủ đề ${tag.name}`} title="Xoá" className={`${iconButton} hover:bg-rose-50 hover:text-rose-600`}><Trash2 size={14} /></button>
                    </div>
                  )}>
                  {canEdit && (
                    <div className="mb-3 flex justify-end gap-2 sm:hidden">
                      <button type="button" onClick={() => setEditing(tag.id)} aria-label={`Sửa chủ đề ${tag.name}`} className={mobileButton}><Pencil size={16} /></button>
                      <button type="button" onClick={() => setDeleting(tag)} aria-label={`Xoá chủ đề ${tag.name}`} className={mobileButton}><Trash2 size={16} /></button>
                    </div>
                  )}
                  {videosFor(tag.id)}
                </TopicRow>
              ))}
              {!loading && data && tags.length > 0 && (
                <>
                  <TopicRow name="Khác" row={data.other} total={total} muted open={expanded === "other"} onToggle={() => toggleRow("other")}>
                    {videosFor("other")}
                  </TopicRow>
                  <tr className="font-bold text-[#20263A] [&>td]:bg-[#F5F2FF]">
                    <td className={`${firstCell} py-3`}>Tổng</td>
                    <NumberCells row={total} total={total} />
                    <td className="hidden sm:table-cell" />
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}
      {aiOpen && <AiChangesModal groupId={groupId} onClose={() => setAiOpen(false)} onChanged={refresh} />}
      <ConfirmModal
        isOpen={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void removeTag()}
        isLoading={removing}
        title="Xoá chủ đề"
        description={`Xoá chủ đề “${deleting?.name}”? Video vẫn được giữ nguyên.`}
        confirmText="Xoá"
        cancelText="Huỷ"
      />
    </section>
  );
}
