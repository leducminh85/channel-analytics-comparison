"use client";

import TopicBackfillPanel from "@/components/TopicBackfillPanel";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Check, ChevronDown, ChevronRight, Film, GitMerge, Loader2, Pencil, RotateCcw, Search, Tags, Trash2, Tv, X,
} from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import SelectMenu from "@/components/SelectMenu";
import { Bone } from "@/components/Skeleton";
import { useLoadMore } from "@/lib/useLoadMore";
import {
  deleteTopicTag, getChannelTagCoverage, getChannelTagVideos, getTagLibrary, getTopicTagVideos, mergeTopicTag, renameTopicTag, restoreTopicTag,
  type ChannelTagCoverage, type ChannelTagVideoFilter, type CoverageSort, type TagLibraryEntry,
} from "@/app/actions/topicTagAdminActions";

type Library = Awaited<ReturnType<typeof getTagLibrary>>;
type ChannelVideos = Awaited<ReturnType<typeof getChannelTagVideos>>["videos"];
type TagVideos = Awaited<ReturnType<typeof getTopicTagVideos>>["videos"];
type Coverage = Awaited<ReturnType<typeof getChannelTagCoverage>>;

// Tags shown per column before scrolling loads more.
const TAG_STEP = 25;

const numberFormat = new Intl.NumberFormat("vi-VN");
const compact = new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 });

// One colour per kind of tag, the same in both tabs.
const CATEGORY_STYLE: Record<string, { dot: string; chip: string }> = {
  CATEGORY: { dot: "bg-slate-500", chip: "bg-slate-50 text-slate-700 ring-slate-200" },
  TOPIC: { dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700 ring-sky-200" },
  CHARACTER: { dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700 ring-violet-200" },
  BEHAVIOR: { dot: "bg-amber-500", chip: "bg-amber-50 text-amber-700 ring-amber-200" },
  ANGLE: { dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 ring-rose-200" },
  OTHER: { dot: "bg-slate-400", chip: "bg-slate-100 text-slate-600 ring-slate-200" },
};

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").toLowerCase();

export default function TopicTagManager() {
  const [tab, setTab] = useState<"library" | "channels">("library");
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <h1 className="text-2xl font-extrabold tracking-tight text-[#20263A]">Quản lý tag chủ đề</h1>
      <TopicBackfillPanel />
      <div role="tablist" aria-label="Quản lý tag" className="inline-flex rounded-xl border border-[#E5EAF4] bg-white p-1">
        {([["library", "Kho tag", Tags], ["channels", "Theo kênh", Tv]] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === key ? "bg-[#7357FF] text-white" : "text-[#475467] hover:bg-[#F7F9FF]"}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {/* Both tabs stay mounted: switching back shows the loaded data instead of reloading it. */}
      <div hidden={tab !== "library"}><TagLibrary /></div>
      <div hidden={tab !== "channels"}><ChannelCoverage /></div>
    </div>
  );
}

/* ---------------------------------- Kho tag ---------------------------------- */

function TagLibrary() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<TagLibraryEntry | null>(null);
  const [toMerge, setToMerge] = useState<{ entry: TagLibraryEntry; category: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [viewing, setViewing] = useState<{ entry: TagLibraryEntry; category: string } | null>(null);

  useEffect(() => {
    getTagLibrary().then(setLibrary).catch(err => setError((err as Error).message));
  }, []);

  async function run<T>(action: () => Promise<T>, after: (result: T) => void) {
    setBusy(true);
    setError("");
    try {
      after(await action());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(entry: TagLibraryEntry) {
    setEditing(entry.tag);
    setDraft(entry.label);
  }

  function saveEdit(entry: TagLibraryEntry) {
    const label = draft.trim() === entry.defaultLabel ? "" : draft.trim();
    run(() => renameTopicTag({ tag: entry.tag, label }), next => { setLibrary(next); setEditing(null); setNotice(`Đã đổi tên tag thành "${label || entry.defaultLabel}".`); });
  }

  const visible = useMemo(() => {
    if (!library) return [];
    const q = normalize(query.trim());
    return library.map(category => ({
      ...category,
      tags: q ? category.tags.filter(tag => normalize(`${tag.label} ${tag.tag} ${tag.hint}`).includes(q)) : category.tags,
    }));
  }, [library, query]);

  if (!library) {
    return error
      ? <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      : <LibrarySkeleton />;
  }

  const totalTags = library.reduce((sum, category) => sum + category.tags.filter(tag => !tag.deleted).length, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 sm:max-w-sm">
          <span className="sr-only">Tìm tag</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" aria-hidden="true" />
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Tìm tag…"
            className="h-10 w-full rounded-xl border border-[#E5EAF4] bg-white pl-9 pr-3 text-sm text-[#20263A] outline-none focus:border-[#7357FF] focus:ring-2 focus:ring-[#7357FF]/15"
          />
        </label>
        <p className="text-sm text-[#667085]">{numberFormat.format(totalTags)} tag đang dùng</p>
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <span className="flex items-center gap-2"><Check className="h-4 w-4" aria-hidden="true" />{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Đóng thông báo" className="rounded p-1 hover:bg-emerald-100"><X className="h-4 w-4" /></button>
        </div>
      )}
      {error && <p className="rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        {visible.map(category => {
          const style = CATEGORY_STYLE[category.key] ?? CATEGORY_STYLE.OTHER;
          const active = category.tags.filter(tag => !tag.deleted);
          const deleted = category.tags.filter(tag => tag.deleted);
          return (
            <section key={category.key} aria-labelledby={`cat-${category.key}`} className="flex flex-col overflow-hidden rounded-2xl border border-[#E5EAF4] bg-white">
              <header className="flex items-center justify-between gap-2 border-b border-[#E5EAF4] px-4 py-3">
                <h2 id={`cat-${category.key}`} className="flex items-center gap-2 text-sm font-bold text-[#20263A]">
                  <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} aria-hidden="true" />
                  {category.label}
                </h2>
                <span className="text-xs font-medium text-[#667085]">{active.length} tag</span>
              </header>
              <TagColumn key={`${category.key}-${query}`} entries={active}>{entry => (
                  <li key={entry.tag} className="group px-4 py-2.5">
                    {editing === entry.tag ? (
                      <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); saveEdit(entry); }}>
                        <input
                          autoFocus
                          value={draft}
                          onChange={event => setDraft(event.target.value)}
                          onKeyDown={event => { if (event.key === "Escape") setEditing(null); }}
                          aria-label={`Tên mới cho tag ${entry.label}`}
                          maxLength={60}
                          className="h-8 min-w-0 flex-1 rounded-lg border border-[#7357FF] px-2 text-sm outline-none ring-2 ring-[#7357FF]/15"
                        />
                        <button type="submit" disabled={busy} aria-label="Lưu tên" className="rounded-lg bg-[#7357FF] p-1.5 text-white hover:bg-[#5F45E8] disabled:opacity-50"><Check className="h-4 w-4" /></button>
                        <button type="button" onClick={() => setEditing(null)} aria-label="Huỷ" className="rounded-lg p-1.5 text-[#667085] hover:bg-[#F1F4FF]"><X className="h-4 w-4" /></button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setViewing({ entry, category: category.key })}
                          title={[entry.renamed ? `Tên gốc: ${entry.defaultLabel}` : entry.tag, entry.hint].filter(Boolean).join(" · ")}
                          className="min-w-0 flex-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-[#7357FF]/30"
                        >
                          <span className="block truncate text-sm font-semibold text-[#20263A] group-hover:text-[#7357FF]">{entry.label}</span>
                        </button>
                        <span className="shrink-0 rounded-full bg-[#F1F4FF] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#475467]" title={`${numberFormat.format(entry.videos)} video`}>
                          {compact.format(entry.videos)}
                        </span>
                        <div className="flex shrink-0 items-center opacity-100 transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                          <IconButton label={`Sửa tên ${entry.label}`} onClick={() => startEdit(entry)}><Pencil className="h-3.5 w-3.5" /></IconButton>
                          <IconButton label={`Gộp ${entry.label} vào tag khác`} onClick={() => setToMerge({ entry, category: category.key })}><GitMerge className="h-3.5 w-3.5" /></IconButton>
                          <IconButton label={`Xoá ${entry.label}`} danger onClick={() => setToDelete(entry)}><Trash2 className="h-3.5 w-3.5" /></IconButton>
                        </div>
                      </div>
                    )}
                  </li>
              )}</TagColumn>
              {deleted.length > 0 && <DeletedTags tags={deleted} busy={busy} onRestore={entry => run(() => restoreTopicTag({ tag: entry.tag }), next => { setLibrary(next); setNotice(`Đã khôi phục tag "${entry.label}". AI sẽ gắn lại tag này cho video mới.`); })} />}
            </section>
          );
        })}
      </div>

      {viewing && <TagVideosPanel entry={viewing.entry} category={viewing.category} onClose={() => setViewing(null)} />}

      <ConfirmModal
        isOpen={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        isLoading={busy}
        title={`Xoá tag "${toDelete?.label ?? ""}"?`}
        description={`Tag sẽ bị gỡ khỏi ${numberFormat.format(toDelete?.videos ?? 0)} video và AI sẽ không gắn tag này nữa. Có thể khôi phục để AI dùng lại, nhưng các video đã gỡ sẽ không tự có lại tag.`}
        confirmText="Xoá tag"
        onConfirm={() => {
          const entry = toDelete!;
          run(() => deleteTopicTag({ tag: entry.tag }), result => {
            setLibrary(result.library);
            setToDelete(null);
            setNotice(`Đã xoá tag "${entry.label}" khỏi ${numberFormat.format(result.removed)} video.`);
          });
        }}
      />

      {toMerge && library && (
        <MergeDialog
          entry={toMerge.entry}
          targets={(toMerge.category === "OTHER" ? library.filter(category => category.key !== "OTHER") : library.filter(category => category.key === toMerge.category))
            .flatMap(category => category.tags.filter(tag => !tag.deleted && tag.tag !== toMerge.entry.tag).map(tag => ({ ...tag, category: category.label })))}
          busy={busy}
          onClose={() => setToMerge(null)}
          onMerge={into => {
            const entry = toMerge.entry;
            run(() => mergeTopicTag({ tag: entry.tag, into: into.tag }), result => {
              setLibrary(result.library);
              setToMerge(null);
              setNotice(`Đã gộp "${entry.label}" vào "${into.label}" (${numberFormat.format(entry.videos)} video).`);
            });
          }}
        />
      )}
    </div>
  );
}

/** One column of the tag library: the first tags, then more as the user scrolls down. */
function TagColumn({ entries, children }: { entries: TagLibraryEntry[]; children: (entry: TagLibraryEntry) => React.ReactNode }) {
  const [shown, setShown] = useState(TAG_STEP);
  const more = shown < entries.length;
  const sentinel = useLoadMore<HTMLLIElement>(() => setShown(count => count + TAG_STEP), more);
  return (
    <ul className="divide-y divide-[#F0F2F7]">
      {entries.slice(0, shown).map(entry => <Fragment key={entry.tag}>{children(entry)}</Fragment>)}
      {more && <li ref={sentinel} className="space-y-1.5 px-4 py-3" aria-hidden="true"><Bone className="h-3.5 w-2/3" /><Bone className="h-3.5 w-1/2" /></li>}
      {!entries.length && <li className="px-4 py-6 text-center text-sm text-[#98A2B3]">Không có tag phù hợp.</li>}
    </ul>
  );
}

function IconButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`rounded-lg p-1.5 transition-colors ${danger ? "text-[#98A2B3] hover:bg-red-50 hover:text-red-600" : "text-[#98A2B3] hover:bg-[#F1F4FF] hover:text-[#7357FF]"}`}
    >
      {children}
    </button>
  );
}

function DeletedTags({ tags, busy, onRestore }: { tags: TagLibraryEntry[]; busy: boolean; onRestore: (entry: TagLibraryEntry) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-auto border-t border-[#E5EAF4] bg-[#FAFBFD]">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#667085] hover:text-[#20263A]">
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        Đã xoá ({tags.length})
      </button>
      {open && (
        <ul className="pb-2">
          {tags.map(entry => (
            <li key={entry.tag} className="flex items-center gap-3 px-4 py-1.5">
              <span className="min-w-0 flex-1 truncate text-sm text-[#98A2B3] line-through">{entry.label}</span>
              <button type="button" disabled={busy} onClick={() => onRestore(entry)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#7357FF] hover:bg-[#EEE9FF] disabled:opacity-50">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Khôi phục
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MergeDialog({ entry, targets, busy, onClose, onMerge }: {
  entry: TagLibraryEntry;
  targets: (TagLibraryEntry & { category: string })[];
  busy: boolean;
  onClose: () => void;
  onMerge: (into: TagLibraryEntry) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<TagLibraryEntry | null>(null);
  const q = normalize(query.trim());
  const list = q ? targets.filter(tag => normalize(`${tag.label} ${tag.tag}`).includes(q)) : targets;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="merge-title">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
      <div className="relative flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-[#E5EAF4] px-5 py-4">
          <h3 id="merge-title" className="text-base font-bold text-[#20263A]">Gộp &quot;{entry.label}&quot; vào tag khác</h3>
          <p className="mt-1 text-sm text-[#667085]">{numberFormat.format(entry.videos)} video sẽ chuyển sang tag bạn chọn, sau đó &quot;{entry.label}&quot; bị xoá.</p>
        </div>
        <div className="px-5 pt-3">
          <input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Tìm tag đích…"
            aria-label="Tìm tag đích"
            className="h-9 w-full rounded-xl border border-[#E5EAF4] px-3 text-sm outline-none focus:border-[#7357FF] focus:ring-2 focus:ring-[#7357FF]/15"
          />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-3 py-2" role="listbox" aria-label="Tag đích">
          {list.map(tag => (
            <li key={tag.tag}>
              <button
                type="button"
                role="option"
                aria-selected={picked?.tag === tag.tag}
                onClick={() => setPicked(tag)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm ${picked?.tag === tag.tag ? "bg-[#EEE9FF] font-semibold text-[#3B2F8F]" : "text-[#20263A] hover:bg-[#F7F9FF]"}`}
              >
                <span className="min-w-0 flex-1 truncate">{tag.label}</span>
                {targets.some(other => other.category !== tag.category) && <span className="text-xs text-[#98A2B3]">{tag.category}</span>}
                <span className="text-xs tabular-nums text-[#667085]">{compact.format(tag.videos)}</span>
              </button>
            </li>
          ))}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-[#98A2B3]">Không có tag phù hợp.</li>}
        </ul>
        <div className="flex gap-3 border-t border-[#E5EAF4] px-5 py-4">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 rounded-xl border border-[#E5EAF4] px-4 py-2.5 text-sm font-semibold text-[#20263A] hover:bg-slate-50 disabled:opacity-50">Huỷ</button>
          <button
            type="button"
            disabled={!picked || busy}
            onClick={() => picked && onMerge(picked)}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#7357FF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5F45E8] disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Gộp tag
          </button>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------- Theo kênh --------------------------------- */

const SORTS: [CoverageSort, string][] = [
  ["untagged", "Còn nhiều video chưa gắn"],
  ["progress", "Tiến độ thấp nhất"],
  ["tagged", "Đã gắn nhiều nhất"],
  ["name", "Tên kênh"],
];

function ChannelCoverage() {
  const [data, setData] = useState<Coverage | null>(null);
  const [rows, setRows] = useState<ChannelTagCoverage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<CoverageSort>("untagged");
  const [open, setOpen] = useState<string | null>(null);

  // A new search or sort starts over from the first page.
  const restart = () => { setLoading(true); setRows([]); };
  // Typing waits a moment before searching on the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query.trim() === search) return;
      restart();
      setSearch(query.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [query, search]);

  // Callers set `loading` first; the request only sets state once it settles.
  const load = useCallback((offset: number) => {
    getChannelTagCoverage({ query: search, sort, offset })
      .then(result => {
        setError("");
        setData(result);
        setRows(current => offset ? [...current, ...result.channels] : result.channels);
      })
      .catch(err => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [search, sort]);

  useEffect(() => { load(0); }, [load]);
  const sentinel = useLoadMore<HTMLTableRowElement>(() => { setLoading(true); load(rows.length); }, Boolean(data?.hasMore) && !loading);

  if (!data) {
    return error
      ? <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      : <CoverageSkeleton />;
  }

  const { totals } = data;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Kênh đã gắn xong" value={`${numberFormat.format(totals.finished)} / ${numberFormat.format(totals.channels)}`} />
        <Stat label="Video đã gắn tag" value={`${numberFormat.format(totals.tagged)} / ${numberFormat.format(totals.total)}`} progress={totals.total ? totals.tagged / totals.total : 0} />
        <Stat label="Video chưa gắn tag" value={numberFormat.format(totals.total - totals.tagged)} />
        <Stat label="Tiến độ" value={`${totals.total ? Math.floor((totals.tagged / totals.total) * 100) : 0}%`} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E5EAF4] bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-[#E5EAF4] px-4 py-3">
          <label className="relative min-w-0 flex-1 sm:max-w-xs">
            <span className="sr-only">Tìm kênh</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" aria-hidden="true" />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Tìm kênh…"
              className="h-9 w-full rounded-xl border border-[#E5EAF4] pl-9 pr-3 text-sm outline-none focus:border-[#7357FF] focus:ring-2 focus:ring-[#7357FF]/15"
            />
          </label>
          <SelectMenu<CoverageSort> label="Sắp xếp kênh" value={sort} onChange={value => { if (value !== sort) { restart(); setSort(value); } }} options={SORTS} />
          <span className="text-sm text-[#667085] sm:ml-auto">{numberFormat.format(totals.matching)} kênh</span>
        </div>
        {error && <p className="m-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-[#FAFBFD] text-xs font-semibold text-[#667085]">
              <tr>
                <th scope="col" className="px-4 py-2.5">Kênh</th>
                <th scope="col" className="px-4 py-2.5">Đã gắn / tổng video</th>
                <th scope="col" className="px-4 py-2.5 text-right">Chưa gắn</th>
                <th scope="col" className="px-4 py-2.5 text-right">Số tag khác nhau</th>
                <th scope="col" className="px-4 py-2.5 text-right">Gắn gần nhất</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F2F7]">
              {rows.map(channel => {
                const expanded = open === channel.id;
                return (
                  <Fragment key={channel.id}>
                    <tr className={`cursor-pointer transition-colors ${expanded ? "bg-[#F7F5FF]" : "hover:bg-[#FAFBFD]"}`} onClick={() => setOpen(expanded ? null : channel.id)}>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={event => { event.stopPropagation(); setOpen(expanded ? null : channel.id); }}
                          className="flex min-w-0 items-center gap-3 text-left"
                        >
                          {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-[#7357FF]" /> : <ChevronRight className="h-4 w-4 shrink-0 text-[#98A2B3]" />}
                          <ChannelAvatar channel={channel} />
                          <span className="truncate font-semibold text-[#20263A]">{channel.title}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <Progress done={channel.tagged} total={channel.total} />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#475467]">
                        {numberFormat.format(channel.untagged)}
                        {channel.failed > 0 && <span className="ml-1 text-xs text-red-600">({channel.failed} lỗi)</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#475467]">{channel.distinctTags || "–"}</td>
                      <td className="px-4 py-2.5 text-right text-xs text-[#667085]">{channel.lastTaggedAt ? new Date(channel.lastTaggedAt).toLocaleDateString("vi-VN") : "Chưa gắn"}</td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={5} className="bg-[#FCFCFF] px-4 py-4">
                          <ChannelVideoTags channel={channel} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {loading && Array.from({ length: rows.length ? 3 : 10 }, (_, row) => <CoverageRowSkeleton key={`s-${row}`} row={row} />)}
              {!loading && data.hasMore && <tr ref={sentinel} aria-hidden="true"><td colSpan={5} className="h-px p-0" /></tr>}
              {!loading && !rows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-[#98A2B3]">Không có kênh phù hợp.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function CoverageRowSkeleton({ row }: { row: number }) {
  return (
    <tr aria-hidden="true">
      <td className="px-4 py-3"><div className="flex items-center gap-3"><Bone className="h-4 w-4" /><Bone className="h-7 w-7 rounded-full" /><Bone className={`h-3.5 ${["w-40", "w-32", "w-48"][row % 3]}`} /></div></td>
      <td className="px-4 py-3"><div className="flex items-center gap-3"><Bone className="h-1.5 w-28 rounded-full" /><Bone className="h-3 w-14" /></div></td>
      <td className="px-4 py-3"><Bone className="ml-auto h-3.5 w-10" /></td>
      <td className="px-4 py-3"><Bone className="ml-auto h-3.5 w-8" /></td>
      <td className="px-4 py-3"><Bone className="ml-auto h-3 w-16" /></td>
    </tr>
  );
}

function Stat({ label, value, hint, progress }: { label: string; value: string; hint?: string; progress?: number }) {
  return (
    <div className="rounded-2xl border border-[#E5EAF4] bg-white px-4 py-3">
      <p className="text-xs font-medium text-[#667085]">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-[#20263A]">{value}</p>
      {progress !== undefined && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#F1F4FF]" aria-hidden="true">
          <div className="h-full rounded-full bg-[#7357FF]" style={{ width: `${Math.min(100, progress * 100)}%` }} />
        </div>
      )}
      {hint && <p className="mt-1 text-xs text-[#98A2B3]">{hint}</p>}
    </div>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  if (!total) return <span className="text-xs text-[#98A2B3]">Chưa có video</span>;
  const ratio = done / total;
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[#F1F4FF]" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className={`h-full rounded-full ${ratio >= 1 ? "bg-emerald-500" : "bg-[#7357FF]"}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <span className="text-xs tabular-nums text-[#475467]">{numberFormat.format(done)} / {numberFormat.format(total)}</span>
    </div>
  );
}

function ChannelAvatar({ channel, size = "md" }: { channel: { title: string; logo_url: string | null }; size?: "sm" | "md" }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`relative shrink-0 overflow-hidden rounded-full bg-[#F1F4FF] ${size === "sm" ? "h-4 w-4" : "h-7 w-7"}`}>
      {channel.logo_url && !failed
        ? <Image src={channel.logo_url} alt="" fill sizes={size === "sm" ? "16px" : "28px"} className="object-cover" onError={() => setFailed(true)} />
        : <span className={`flex h-full w-full items-center justify-center font-bold text-[#7357FF] ${size === "sm" ? "text-[9px]" : "text-xs"}`}>{channel.title.charAt(0).toUpperCase()}</span>}
    </span>
  );
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  TAGGED: { label: "Đã gắn", className: "bg-emerald-50 text-emerald-700" },
  PENDING: { label: "Chưa gắn", className: "bg-slate-100 text-slate-600" },
  ERROR: { label: "Lỗi", className: "bg-red-50 text-red-700" },
};

function ChannelVideoTags({ channel }: { channel: ChannelTagCoverage }) {
  const [filter, setFilter] = useState<ChannelTagVideoFilter>("all");
  const [videos, setVideos] = useState<ChannelVideos>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Callers set `loading` first; the effect below only sets state once the request settles.
  const load = useCallback((nextFilter: ChannelTagVideoFilter, nextPage: number) => {
    getChannelTagVideos({ channelId: channel.id, filter: nextFilter, page: nextPage })
      .then(result => {
        setError("");
        setVideos(current => nextPage ? [...current, ...result.videos] : result.videos);
        setHasMore(result.hasMore);
        setPage(nextPage);
      })
      .catch(err => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [channel.id]);

  useEffect(() => { load(filter, 0); }, [filter, load]);
  const sentinel = useLoadMore<HTMLLIElement>(() => { setLoading(true); load(filter, page + 1); }, hasMore && !loading);

  const filters: [ChannelTagVideoFilter, string, number][] = [
    ["all", "Tất cả", channel.total],
    ["tagged", "Đã gắn", channel.tagged],
    ["untagged", "Chưa gắn", channel.untagged],
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc video">
        {filters.map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => { if (key !== filter) { setLoading(true); setVideos([]); setFilter(key); } }}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${filter === key ? "bg-[#7357FF] text-white" : "bg-white text-[#475467] ring-1 ring-[#E5EAF4] hover:bg-[#F1F4FF]"}`}
          >
            {label} · {numberFormat.format(count)}
          </button>
        ))}
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-[#F0F2F7] overflow-hidden rounded-xl border border-[#E5EAF4] bg-white">
        {videos.map(video => {
          const badge = STATUS_BADGE[video.status];
          return (
            <li key={video.id} className="flex items-start gap-3 px-3 py-2.5">
              <span className="w-8 shrink-0 pt-1 text-right text-xs tabular-nums text-[#98A2B3]">#{video.rank}</span>
              <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="relative h-[54px] w-24 shrink-0 overflow-hidden rounded-lg bg-[#F1F4FF]">
                {video.thumbnail ? <Image src={video.thumbnail} alt="" fill sizes="96px" className="object-cover" /> : <Film className="absolute inset-0 m-auto h-5 w-5 text-slate-300" />}
              </a>
              <div className="min-w-0 flex-1">
                <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm font-medium text-[#20263A] hover:text-[#7357FF]">{video.title}</a>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.className}`} title={video.error ?? undefined}>{badge.label}</span>
                  {video.tags.map(tag => (
                    <span key={tag.tag} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${(CATEGORY_STYLE[tag.category] ?? CATEGORY_STYLE.OTHER).chip}`}>{tag.label}</span>
                  ))}
                  {video.status === "TAGGED" && !video.tags.length && <span className="text-[11px] text-[#98A2B3]">Không tìm thấy tag phù hợp</span>}
                </div>
              </div>
              <span className="shrink-0 pt-1 text-xs tabular-nums text-[#667085]">{compact.format(Number(video.viewCount))} view</span>
            </li>
          );
        })}
        {loading && <VideoRowsSkeleton rows={videos.length ? 3 : 6} />}
        {!loading && hasMore && <li ref={sentinel} aria-hidden="true" className="h-px" />}
        {!loading && !videos.length && <li className="px-3 py-8 text-center text-sm text-[#98A2B3]">Không có video.</li>}
      </ul>
    </div>
  );
}

/* --------------------------- Video của một tag --------------------------- */

function TagVideosPanel({ entry, category, onClose }: { entry: TagLibraryEntry; category: string; onClose: () => void }) {
  const [videos, setVideos] = useState<TagVideos>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const style = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.OTHER;

  // Callers set `loading` first; the effect below only sets state once the request settles.
  const load = useCallback((nextPage: number) => {
    getTopicTagVideos({ tag: entry.tag, page: nextPage })
      .then(result => {
        setError("");
        setVideos(current => nextPage ? [...current, ...result.videos] : result.videos);
        setTotal(result.total);
        setHasMore(result.hasMore);
        setPage(nextPage);
      })
      .catch(err => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [entry.tag]);

  useEffect(() => { load(0); }, [load]);
  const sentinel = useLoadMore<HTMLLIElement>(() => { setLoading(true); load(page + 1); }, hasMore && !loading);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="tag-videos-title">
      <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        <header className="flex items-start gap-3 border-b border-[#E5EAF4] px-5 py-4">
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 id="tag-videos-title" className="truncate text-base font-bold text-[#20263A]">{entry.label}</h2>
            <p className="mt-0.5 text-sm text-[#667085]">
              {total === null ? <span className="inline-block h-3.5 w-28 animate-pulse rounded bg-[#EEF1F7] align-middle" /> : `${numberFormat.format(total)} video`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg p-1.5 text-[#667085] hover:bg-[#F1F4FF]"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && <p className="m-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <ul className="divide-y divide-[#F0F2F7]">
            {videos.map((video, index) => (
              <li key={video.id} className="flex items-start gap-3 px-5 py-3">
                <span className="w-6 shrink-0 pt-1 text-right text-xs tabular-nums text-[#98A2B3]">{index + 1}</span>
                <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="relative h-[54px] w-24 shrink-0 overflow-hidden rounded-lg bg-[#F1F4FF]">
                  {video.thumbnail ? <Image src={video.thumbnail} alt="" fill sizes="96px" className="object-cover" /> : <Film className="absolute inset-0 m-auto h-5 w-5 text-slate-300" />}
                </a>
                <div className="min-w-0 flex-1">
                  <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm font-medium text-[#20263A] hover:text-[#7357FF]">{video.title}</a>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#667085]">
                    <ChannelAvatar channel={video.channel} size="sm" />
                    <span className="truncate">{video.channel.title}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 tabular-nums">{compact.format(Number(video.viewCount))} view</span>
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {video.waiting && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700" title="Tag cũ, video sẽ được gắn lại trong đợt chạy đêm">Chờ gắn lại</span>}
                    {video.tags.map(tag => (
                      <span
                        key={tag.tag}
                        className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ${(CATEGORY_STYLE[tag.category] ?? CATEGORY_STYLE.OTHER).chip} ${tag.tag === entry.tag ? "font-bold" : "font-medium opacity-80"}`}
                      >
                        {tag.label}
                      </span>
                    ))}
                  </div>
                </div>
              </li>
            ))}
            {loading && <VideoRowsSkeleton rows={videos.length ? 3 : 8} padded />}
            {!loading && hasMore && <li ref={sentinel} aria-hidden="true" className="h-px" />}
            {!loading && !videos.length && !error && <li className="px-5 py-12 text-center text-sm text-[#98A2B3]">Chưa có video nào mang tag này.</li>}
          </ul>
        </div>
      </aside>
    </div>
  );
}

/* -------------------------------- Skeletons -------------------------------- */

function LibrarySkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Đang tải kho tag">
      <div className="flex items-center gap-3">
        <Bone className="h-10 w-full sm:max-w-sm rounded-xl" />
        <Bone className="h-4 w-28" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map(column => (
          <div key={column} className="overflow-hidden rounded-2xl border border-[#E5EAF4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E5EAF4] px-4 py-3">
              <Bone className="h-4 w-24" />
              <Bone className="h-3 w-10" />
            </div>
            <div className="divide-y divide-[#F0F2F7]">
              {Array.from({ length: 9 }, (_, row) => (
                <div key={row} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Bone className={`h-3.5 ${["w-3/4", "w-1/2", "w-2/3"][row % 3]}`} />
                    <Bone className="h-2.5 w-1/3" />
                  </div>
                  <Bone className="h-5 w-9 rounded-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CoverageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Đang tải thống kê kênh">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map(card => (
          <div key={card} className="space-y-2 rounded-2xl border border-[#E5EAF4] bg-white px-4 py-3">
            <Bone className="h-3 w-28" />
            <Bone className="h-6 w-20" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#E5EAF4] bg-white">
        <div className="flex items-center gap-3 border-b border-[#E5EAF4] px-4 py-3">
          <Bone className="h-9 w-full sm:max-w-xs rounded-xl" />
          <Bone className="h-9 w-44 rounded-xl" />
        </div>
        <div className="divide-y divide-[#F0F2F7]">
          {Array.from({ length: 10 }, (_, row) => (
            <div key={row} className="flex items-center gap-4 px-4 py-3">
              <Bone className="h-7 w-7 shrink-0 rounded-full" />
              <Bone className={`h-3.5 ${["w-40", "w-32", "w-48"][row % 3]}`} />
              <Bone className="ml-auto h-1.5 w-28 rounded-full" />
              <Bone className="h-3.5 w-10" />
              <Bone className="h-3.5 w-10" />
              <Bone className="hidden h-3.5 w-16 sm:block" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function VideoRowsSkeleton({ rows, padded }: { rows: number; padded?: boolean }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <li key={`skeleton-${row}`} className={`flex items-start gap-3 py-2.5 ${padded ? "px-5" : "px-3"}`} aria-hidden="true">
          <Bone className="mt-1 h-3 w-6 shrink-0" />
          <Bone className="h-[54px] w-24 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <Bone className={`h-3.5 ${["w-11/12", "w-4/5", "w-3/4"][row % 3]}`} />
            <Bone className="h-3 w-1/3" />
            <div className="flex gap-1.5">
              <Bone className="h-4 w-16 rounded-full" />
              <Bone className="h-4 w-20 rounded-full" />
            </div>
          </div>
        </li>
      ))}
    </>
  );
}
