"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronDown, Search, Share2, Users, X } from "lucide-react";
import { getAdminGroupOwners, getAdminGroups, type AdminGroupSort } from "@/app/actions/adminGroupActions";
import { getGroupVisual } from "@/lib/groupTheme";
import SelectMenu from "@/components/SelectMenu";
import { Bone } from "@/components/Skeleton";
import { useLoadMore } from "@/lib/useLoadMore";

type OwnersPage = Awaited<ReturnType<typeof getAdminGroupOwners>>;
type GroupsPage = Awaited<ReturnType<typeof getAdminGroups>>;
type Owner = OwnersPage["owners"][number];
type Group = GroupsPage["groups"][number];

const SORT_OPTIONS: [AdminGroupSort, string][] = [
  ["newest", "Mới tạo nhất"],
  ["oldest", "Cũ nhất"],
  ["channels", "Nhiều kênh nhất"],
  ["name", "Tên A–Z"],
];

const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const numberFormat = new Intl.NumberFormat("vi-VN");

function ownerLabel(owner: { name: string | null; email: string | null } | null | undefined) {
  return owner?.name || owner?.email || "Không rõ";
}

function errorText(error: unknown) {
  return error instanceof Error && error.message.length < 200 && !/Prisma|invocation/.test(error.message)
    ? error.message : "Không tải được dữ liệu. Vui lòng thử lại.";
}

/** Debounced copy of a value; the timer is the only effect, state is set from its callback. */
function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function Initial({ owner, active }: { owner: { name: string | null; email: string | null }; active?: boolean }) {
  return (
    <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${active ? "bg-[#7357FF] text-white" : "bg-[#EEE9FF] text-[#7357FF]"}`}>
      {ownerLabel(owner).charAt(0).toUpperCase()}
    </span>
  );
}

function GroupIcon({ group }: { group: Group }) {
  const { Icon, gradient } = getGroupVisual(group);
  return (
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} text-white`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

function ChannelLogos({ group }: { group: Group }) {
  if (!group.channels.length) return <span className="text-xs text-[#667085]">Chưa có kênh</span>;
  const extra = group.channelCount - group.channels.length;
  return (
    <span className="flex items-center">
      <span className="flex -space-x-1.5">
        {group.channels.map(channel => (
          <span key={channel.id} title={channel.title} className="relative h-6 w-6 overflow-hidden rounded-full border-2 border-white bg-[#F1F4FF]">
            {channel.logo_url
              ? <Image src={channel.logo_url} alt="" fill sizes="24px" className="object-cover" />
              : <span className="flex h-full w-full items-center justify-center text-[10px] font-bold text-[#7357FF]">{channel.title.charAt(0).toUpperCase()}</span>}
          </span>
        ))}
      </span>
      {extra > 0 && <span className="ml-1.5 text-xs font-semibold text-[#667085]">+{numberFormat.format(extra)}</span>}
    </span>
  );
}

export default function AdminGroupsBrowser({ initialOwnerId, initialSearch, initialSort }: {
  initialOwnerId: string;
  initialSearch: string;
  initialSort: AdminGroupSort;
}) {
  // Filters, mirrored into the URL so a filtered view can be linked and survives reload.
  const [ownerId, setOwnerId] = useState(initialOwnerId);
  const [search, setSearch] = useState(initialSearch);
  const [sort, setSort] = useState<AdminGroupSort>(initialSort);
  const [ownerSearch, setOwnerSearch] = useState("");
  const [ownersOpen, setOwnersOpen] = useState(false);
  const query = useDebounced(search);
  const ownerQuery = useDebounced(ownerSearch);

  useEffect(() => {
    const params = new URLSearchParams();
    if (ownerId) params.set("owner", ownerId);
    if (query.trim()) params.set("q", query.trim());
    if (sort !== "newest") params.set("sort", sort);
    const next = `${window.location.pathname}${params.size ? `?${params}` : ""}`;
    window.history.replaceState(window.history.state, "", next);
  }, [ownerId, query, sort]);

  // Owners list: first page per search term, "load more" appends.
  const [owners, setOwners] = useState<{ key: string; data: OwnersPage | null; error: string } | null>(null);
  const [ownersMore, setOwnersMore] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getAdminGroupOwners({ search: ownerQuery })
      .then(data => { if (!cancelled) setOwners({ key: ownerQuery, data, error: "" }); })
      .catch(error => { if (!cancelled) setOwners({ key: ownerQuery, data: null, error: errorText(error) }); });
    return () => { cancelled = true; };
  }, [ownerQuery]);
  async function loadMoreOwners() {
    if (!owners?.data) return;
    setOwnersMore(true);
    try {
      const next = await getAdminGroupOwners({ search: ownerQuery, offset: owners.data.owners.length });
      setOwners(prev => prev?.data && prev.key === ownerQuery
        ? { ...prev, data: { ...next, owners: [...prev.data.owners, ...next.owners] } } : prev);
    } finally { setOwnersMore(false); }
  }

  // Groups list: first page per filter, "load more" appends.
  const groupsKey = `${ownerId}|${query.trim()}|${sort}`;
  const [groups, setGroups] = useState<{ key: string; data: GroupsPage | null; error: string } | null>(null);
  const [groupsMore, setGroupsMore] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const key = `${ownerId}|${query.trim()}|${sort}`;
    getAdminGroups({ ownerId: ownerId || undefined, search: query, sort })
      .then(data => { if (!cancelled) setGroups({ key, data, error: "" }); })
      .catch(error => { if (!cancelled) setGroups({ key, data: null, error: errorText(error) }); });
    return () => { cancelled = true; };
  }, [ownerId, query, sort]);
  async function loadMoreGroups() {
    if (!groups?.data) return;
    setGroupsMore(true);
    try {
      const next = await getAdminGroups({ ownerId: ownerId || undefined, search: query, sort, offset: groups.data.groups.length });
      setGroups(prev => prev?.data && prev.key === groupsKey
        ? { ...prev, data: { ...next, groups: [...prev.data.groups, ...next.groups] } } : prev);
    } finally { setGroupsMore(false); }
  }

  const groupsLoading = groups?.key !== groupsKey;
  const groupsData = groups?.data ?? null;
  const ownersData = owners?.data ?? null;
  const ownersLoading = owners?.key !== ownerQuery;
  const ownersSentinel = useLoadMore(() => { void loadMoreOwners(); }, Boolean(ownersData?.hasMore) && !ownersMore && !ownersLoading);
  const groupsSentinel = useLoadMore(() => { void loadMoreGroups(); }, Boolean(groupsData?.hasMore) && !groupsMore && !groupsLoading);
  const selectedOwner = groupsData?.owner ?? ownersData?.owners.find(owner => owner.id === ownerId) ?? null;

  function chooseOwner(id: string) {
    setOwnerId(id);
    setOwnersOpen(false);
  }

  const ownerButton = (owner: Owner | null) => {
    const active = owner ? owner.id === ownerId : !ownerId;
    const count = owner ? owner.groupCount : ownersData?.totalGroups;
    return (
      <button
        key={owner?.id ?? "all"}
        type="button"
        aria-pressed={active}
        onClick={() => chooseOwner(owner?.id ?? "")}
        className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${active ? "bg-[#EEE9FF]" : "hover:bg-[#F7F9FF]"}`}
      >
        {owner ? <Initial owner={owner} active={active} /> : (
          <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${active ? "bg-[#7357FF] text-white" : "bg-[#F1F4FF] text-[#475467]"}`}>
            <Users className="h-4 w-4" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm ${active ? "font-semibold text-[#3B2F8F]" : "font-medium text-[#20263A]"}`}>
            {owner ? ownerLabel(owner) : "Tất cả người dùng"}
            {owner?.isAdmin && <span className="ml-1.5 rounded bg-[#F1F4FF] px-1 py-px text-[12px] font-semibold text-[#475467]">Admin</span>}
          </span>
          {owner?.name && owner.email && <span className="block truncate text-xs text-[#667085]">{owner.email}</span>}
        </span>
        {count !== undefined && (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${active ? "bg-white text-[#7357FF]" : "bg-[#F1F4FF] text-[#475467]"}`}>
            {numberFormat.format(count)}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#20263A]">Tất cả nhóm so sánh</h1>
        {ownersData
          ? <p className="mt-1 text-sm text-[#667085]">{numberFormat.format(ownersData.totalGroups)} nhóm · {numberFormat.format(ownersData.totalOwners)} người dùng</p>
          : <Bone className="mt-2 h-4 w-48" />}
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Owners */}
        <aside aria-label="Lọc theo người sở hữu" className="rounded-2xl border border-[#E5EAF4] bg-white lg:sticky lg:top-6 lg:self-start">
          <button
            type="button"
            onClick={() => setOwnersOpen(open => !open)}
            aria-expanded={ownersOpen}
            className="flex w-full items-center gap-3 px-4 py-3 text-left lg:hidden"
          >
            <span className="text-sm text-[#667085]">Người sở hữu:</span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#20263A]">{ownerId ? ownerLabel(selectedOwner) : "Tất cả"}</span>
            <ChevronDown className={`h-4 w-4 text-[#667085] transition-transform ${ownersOpen ? "rotate-180" : ""}`} />
          </button>
          <div className={`${ownersOpen ? "" : "max-lg:hidden"} border-t border-[#E5EAF4] p-3 lg:border-t-0`}>
            <h2 className="mb-2 hidden px-1 text-sm font-bold text-[#20263A] lg:block">Người sở hữu</h2>
            <div className="relative mb-2">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" aria-hidden="true" />
              <input
                value={ownerSearch}
                onChange={event => setOwnerSearch(event.target.value)}
                aria-label="Tìm người sở hữu"
                placeholder="Tìm tên hoặc email…"
                className="h-10 w-full rounded-xl border border-[#E5EAF4] pl-9 pr-3 text-sm outline-none placeholder:text-[#8A94A6] focus:border-[#7357FF] focus:ring-2 focus:ring-[#7357FF]/10"
              />
            </div>
            <div className="max-h-[60vh] space-y-0.5 overflow-y-auto lg:max-h-[calc(100vh-14rem)]">
              {!ownerSearch && ownerButton(null)}
              {owners?.error && <p role="alert" className="px-2 py-3 text-sm text-rose-700">{owners.error}</p>}
              {ownersData?.owners.map(owner => ownerButton(owner))}
              {ownersData && !ownersData.owners.length && <p className="px-2 py-3 text-sm text-[#667085]">Không có người dùng phù hợp.</p>}
              {((ownersLoading && !ownersData) || ownersMore) && <OwnerSkeleton rows={ownersData ? 3 : 8} />}
              {ownersData?.hasMore && !ownersMore && <div ref={ownersSentinel} aria-hidden="true" className="h-px" />}
            </div>
          </div>
        </aside>

        {/* Groups */}
        <section aria-label="Danh sách nhóm" className="min-w-0 rounded-2xl border border-[#E5EAF4] bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E5EAF4] p-3 sm:p-4">
            <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-auto">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" aria-hidden="true" />
              <input
                value={search}
                onChange={event => setSearch(event.target.value)}
                aria-label="Tìm nhóm"
                placeholder={ownerId ? `Tìm nhóm của ${ownerLabel(selectedOwner)}…` : "Tìm nhóm hoặc người sở hữu…"}
                className="h-10 w-full rounded-xl border border-[#E5EAF4] pl-9 pr-9 text-sm outline-none placeholder:text-[#8A94A6] focus:border-[#7357FF] focus:ring-2 focus:ring-[#7357FF]/10"
              />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label="Xóa tìm kiếm" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#667085] hover:bg-[#F1F4FF]">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex w-full items-center gap-2 text-sm text-[#667085] sm:w-auto">
              <span aria-hidden="true" className="shrink-0">Sắp xếp</span>
              <SelectMenu value={sort} options={SORT_OPTIONS} onChange={setSort} label="Sắp xếp nhóm" size="md" className="flex-1 sm:w-48 sm:flex-none" />
            </div>
          </div>

          <div className="flex min-h-10 flex-wrap items-center gap-2 px-4 py-2.5 text-sm text-[#667085]">
            {groupsLoading ? <Bone className="h-4 w-20" /> : groupsData && (
              <span aria-live="polite">{groupsData.total ? `${numberFormat.format(groupsData.total)} nhóm` : "Không có nhóm nào"}</span>
            )}
            {ownerId && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EEE9FF] py-0.5 pl-2.5 pr-1 font-medium text-[#3B2F8F]">
                Của {ownerLabel(selectedOwner)}
                <button type="button" onClick={() => setOwnerId("")} aria-label="Bỏ lọc người sở hữu" className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
          </div>

          {groups?.error && <p role="alert" className="mx-4 mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{groups.error}</p>}

          {groupsLoading && <GroupSkeleton rows={8} />}

          {!groupsLoading && groupsData && groupsData.groups.length > 0 && (
            <>
              {/* Up to xl: cards (the table needs ~900px) */}
              <ul className="divide-y divide-[#F1F4FF] border-t border-[#F1F4FF] xl:hidden">
                {groupsData.groups.map(group => (
                  <li key={group.id} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <GroupIcon group={group} />
                      <Link href={`/group/${group.id}`} className="min-w-0 flex-1 truncate text-sm font-bold text-[#20263A] hover:text-[#7357FF]">{group.name}</Link>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[#98A2B3]" aria-hidden="true" />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-12 text-xs text-[#667085]">
                      <button type="button" onClick={() => chooseOwner(group.owner.id)} className="max-w-full truncate font-semibold text-[#475467] underline decoration-[#D0D5DD] underline-offset-2">
                        {ownerLabel(group.owner)}
                      </button>
                      <span>{numberFormat.format(group.channelCount)} kênh</span>
                      {group.shareCount > 0 && <span>Chia sẻ {group.shareCount}</span>}
                      <span>{dateFormat.format(new Date(group.createdAt))}</span>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Wide screens: table */}
              <div className="hidden overflow-x-auto xl:block">
                <table className="w-full table-fixed text-left text-sm">
                  <colgroup>
                    <col className={ownerId ? "w-[44%]" : "w-[30%]"} />
                    {!ownerId && <col className="w-[24%]" />}
                    <col className="w-[22%]" />
                    <col className="w-[9%]" />
                    <col className="w-[11%]" />
                    <col className="w-12" />
                  </colgroup>
                  <thead>
                    <tr className="whitespace-nowrap border-y border-[#E5EAF4] bg-[#F7F9FF] text-[12px] font-bold uppercase tracking-wider text-[#667085]">
                      <th className="px-4 py-2.5">Nhóm</th>
                      {!ownerId && <th className="px-4 py-2.5">Người sở hữu</th>}
                      <th className="px-4 py-2.5">Kênh</th>
                      <th className="px-4 py-2.5 text-right">Chia sẻ</th>
                      <th className="px-4 py-2.5 text-right">Ngày tạo</th>
                      <th className="w-12 px-2 py-2.5"><span className="sr-only">Mở</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F4FF]">
                    {groupsData.groups.map(group => (
                      <tr key={group.id} className="group transition-colors hover:bg-[#FAFBFF]">
                        <td className="px-4 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <GroupIcon group={group} />
                            <Link href={`/group/${group.id}`} className="min-w-0 truncate font-bold text-[#20263A] hover:text-[#7357FF]">{group.name}</Link>
                          </div>
                        </td>
                        {!ownerId && (
                          <td className="px-4 py-3">
                            <button type="button" onClick={() => chooseOwner(group.owner.id)} title="Lọc theo người này" className="block max-w-full truncate text-left hover:text-[#7357FF]">
                              <span className="font-semibold text-[#20263A]">{ownerLabel(group.owner)}</span>
                              {group.owner.name && group.owner.email && <span className="block truncate text-xs text-[#667085]">{group.owner.email}</span>}
                            </button>
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="w-8 font-semibold tabular-nums text-[#20263A]">{numberFormat.format(group.channelCount)}</span>
                            <ChannelLogos group={group} />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#475467]">
                          {group.shareCount > 0 ? <span className="inline-flex items-center gap-1"><Share2 className="h-3.5 w-3.5" aria-hidden="true" />{group.shareCount}</span> : "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-[#475467]">{dateFormat.format(new Date(group.createdAt))}</td>
                        <td className="px-2 py-3 text-right">
                          <Link href={`/group/${group.id}`} aria-label={`Mở nhóm ${group.name}`} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#98A2B3] hover:bg-[#EEE9FF] hover:text-[#7357FF]">
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {!groupsLoading && groupsData && !groupsData.groups.length && !groups?.error && (
            <div className="px-4 pb-10 pt-6 text-center">
              <p className="text-sm font-semibold text-[#20263A]">Không tìm thấy nhóm phù hợp</p>
              <p className="mt-1 text-sm text-[#667085]">Thử từ khoá khác hoặc bỏ lọc người sở hữu.</p>
            </div>
          )}

          {groupsMore && <GroupSkeleton rows={3} />}
          {!groupsLoading && groupsData?.hasMore && !groupsMore && <div ref={groupsSentinel} aria-hidden="true" className="h-px" />}
        </section>
      </div>
    </div>
  );
}

function OwnerSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center gap-3 px-2.5 py-2">
          <Bone className="h-8 w-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5"><Bone className={`h-3.5 ${["w-3/4", "w-1/2", "w-2/3"][row % 3]}`} /><Bone className="h-3 w-1/2" /></div>
          <Bone className="h-5 w-7 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function GroupSkeleton({ rows }: { rows: number }) {
  return (
    <div className="divide-y divide-[#F1F4FF] border-t border-[#F1F4FF]" aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center gap-3 px-4 py-3">
          <Bone className="h-9 w-9 shrink-0 rounded-xl" />
          <Bone className={`h-4 ${["w-40", "w-32", "w-48"][row % 3]}`} />
          <Bone className="ml-auto hidden h-4 w-28 sm:block" />
          <div className="hidden -space-x-1.5 sm:flex">{[0, 1, 2].map(logo => <Bone key={logo} className="h-6 w-6 rounded-full border-2 border-white" />)}</div>
          <Bone className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
