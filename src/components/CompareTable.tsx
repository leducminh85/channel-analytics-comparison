"use client";

import Image from "next/image";
import {
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Eye,
  Video,
  Users,
  TrendingUp,
  ExternalLink,
  Trash2,
  Download,
  LoaderCircle,
} from "lucide-react";
import { removeChannelFromGroup } from "@/app/actions/channelActions";
import { useState, useTransition, useMemo } from "react";
import ActionMenu from "./ActionMenu";
import ConfirmModal from "./ConfirmModal";
import SelectMenu from "./SelectMenu";
import { Bone } from "./Skeleton";
import { useLoadMore } from "@/lib/useLoadMore";

interface Channel {
  id: string;
  channel_id: string;
  channel_url: string;
  title: string;
  logo_url: string | null;
  subscriberCount: number;
  videoCount: number;
  viewCount: number;
  views30Days: number;
  dailyStats?: { date_str: string }[];
  monthlyStats?: { month: string }[];
}

type SortKey = "title" | "viewCount" | "videoCount" | "subscriberCount" | "views30Days";
type SortDirection = "asc" | "desc" | null;

const MOBILE_SORTS: (readonly [string, string])[] = [
  ["views30Days:desc", "Views 30 ngày cao nhất"],
  ["viewCount:desc", "Tổng views cao nhất"],
  ["subscriberCount:desc", "Subscriber nhiều nhất"],
  ["videoCount:desc", "Nhiều video nhất"],
  ["title:asc", "Tên kênh A–Z"],
];

function formatNumber(num: number): string {
  if (num >= 1_000_000_000) return (num / 1_000_000_000).toFixed(1) + "B";
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(1) + "K";
  return num.toLocaleString("vi-VN");
}

function hasVidiqData(channel: Channel): boolean {
  return Boolean(channel.dailyStats?.length || channel.monthlyStats?.length);
}

function WaitingPill() {
  return <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">Đang chờ</span>;
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

const NONE_LOADING: { id: string; retrying: boolean }[] = [];
const NONE_WAITING: string[] = [];
/** Links in line shown as rows of their own; the rest is one line. */
const WAITING_ROWS = 5;

export default function CompareTable({
  channels,
  groupId,
  canEdit = true,
  loading = NONE_LOADING,
  waiting = NONE_WAITING,
}: {
  channels: Channel[];
  groupId: string;
  canEdit?: boolean;
  /** New channels whose numbers are still being fetched. */
  loading?: { id: string; retrying: boolean }[];
  /** Links still in line to be added. */
  waiting?: string[];
}) {
  const [isPending, startTransition] = useTransition();
  const [deletingChannel, setDeletingChannel] = useState<{ id: string; title: string } | null>(null);
  const [sortKey, setSortKey] = useState<SortKey | null>("views30Days");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [showAllChannels, setShowAllChannels] = useState(false);

  const handleSort = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("desc");
    } else if (sortDir === "desc") {
      setSortDir("asc");
    } else {
      setSortKey(null);
      setSortDir(null);
    }
  };

  const loadingState = useMemo(() => new Map(loading.map(channel => [channel.id, channel.retrying])), [loading]);
  const sortedChannels = useMemo(() => {
    // New channels stay on top until their growth numbers give them a place in the order.
    const isNew = (channel: Channel) => !hasVidiqData(channel) && loadingState.get(channel.id) === false;
    const newFirst = (a: Channel, b: Channel) => Number(isNew(b)) - Number(isNew(a));
    if (!sortKey || !sortDir) return [...channels].sort(newFirst);
    return [...channels].sort((a, b) => {
      const first = newFirst(a, b);
      if (first) return first;
      let aVal: number | string;
      let bVal: number | string;
      if (sortKey === "title") {
        aVal = a.title.toLowerCase();
        bVal = b.title.toLowerCase();
      } else {
        aVal = a[sortKey];
        bVal = b[sortKey];
      }
      if (aVal < bVal) return sortDir === "asc" ? -1 : 1;
      if (aVal > bVal) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }, [channels, sortKey, sortDir, loadingState]);

  const hasHiddenChannels = channels.length > 8;
  // Expanded, the list still grows 30 rows at a time as the user scrolls.
  const [expandedCount, setExpandedCount] = useState(30);
  const visibleChannels = hasHiddenChannels && !showAllChannels ? sortedChannels.slice(0, 8) : sortedChannels.slice(0, expandedCount);
  const moreRows = visibleChannels.length < sortedChannels.length && (showAllChannels || !hasHiddenChannels);
  const mobileSentinel = useLoadMore<HTMLLIElement>(() => setExpandedCount(count => count + 30), moreRows);
  const tableSentinel = useLoadMore<HTMLTableRowElement>(() => setExpandedCount(count => count + 30), moreRows);

  // Best performer in views30Days
  const best30Id = useMemo(() => {
    if (channels.length < 2) return null;
    return channels.reduce((best, ch) => (ch.views30Days > best.views30Days ? ch : best), channels[0]).id;
  }, [channels]);

  // "0" would read as a real number while a new channel waits for its growth data.
  const isLoading = (channel: Channel) => !hasVidiqData(channel) && loadingState.has(channel.id);
  const views30Days = (channel: Channel) =>
    !isLoading(channel) ? formatNumber(channel.views30Days)
      : loadingState.get(channel.id) ? "Đang thử lại" : "Đang lấy…";
  const moreWaiting = waiting.length - WAITING_ROWS;

  const handleConfirmDelete = () => {
    if (!deletingChannel) return;

    startTransition(async () => {
      try {
        await removeChannelFromGroup(deletingChannel.id, groupId);
        setDeletingChannel(null);
      } catch (error: unknown) {
        alert(getErrorMessage(error, "Không thể xóa kênh khỏi nhóm"));
        setDeletingChannel(null);
      }
    });
  };

  const handleExportCsv = () => {
    const headers = ["Kênh", "YouTube URL", "Tổng Views", "Số Video", "Subscribers", "Views 30 ngày"];
    const rows = sortedChannels.map((c) => [
      `"${c.title.replace(/"/g, '""')}"`,
      `"${c.channel_url}"`,
      c.viewCount,
      c.videoCount,
      c.subscriberCount,
      c.views30Days,
    ]);

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `channel-compare-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (channels.length === 0 && !waiting.length) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] bg-white py-14 px-4 shadow-xs">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F1F4FF] text-[#667085]">
          <Users className="h-6 w-6" />
        </div>
        <p className="text-sm font-bold text-[#20263A]">
          Chưa có kênh nào trong nhóm
        </p>
        <p className="mt-1 text-xs text-[#667085]">
          {canEdit
            ? "Bấm nút \"Thêm kênh\" ở trên để bắt đầu thêm kênh YouTube vào nhóm này"
            : "Nhóm này chưa có kênh nào được thêm"}
        </p>
      </div>
    );
  }

  function SortHeader({
    label,
    sortKeyName,
    icon: Icon,
    align = "right",
  }: {
    label: string;
    sortKeyName: SortKey;
    icon: typeof Eye;
    align?: "left" | "right";
  }) {
    const isActive = sortKey === sortKeyName;
    return (
      <th
        className={`whitespace-nowrap px-4 py-3 text-${align} text-[12px] font-bold uppercase tracking-wider text-[#667085]`}
      >
        <button
          type="button"
          onClick={() => handleSort(sortKeyName)}
          className={`flex items-center gap-1.5 rounded-lg px-2 py-1 transition-colors hover:bg-[#F1F4FF] hover:text-[#20263A] ${
            align === "right" ? "ml-auto" : "mr-auto"
          } ${isActive ? "text-[#7357FF] font-bold" : ""}`}
          title={`Sắp xếp theo ${label}`}
        >
          <Icon className="h-3.5 w-3.5" />
          <span>{label}</span>
          {isActive && sortDir === "desc" ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#7357FF]" />
          ) : isActive && sortDir === "asc" ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#7357FF]" />
          ) : (
            <ChevronsUpDown className="h-3 w-3 text-[#CBD5E1]" />
          )}
        </button>
      </th>
    );
  }

  return (
    <div className="rounded-2xl border border-[#E5EAF4] bg-white shadow-[0_2px_8px_rgba(32,38,58,0.03)]">
      {/* Table Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAF4] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#7357FF]" />
          <h2 className="text-sm font-bold text-[#20263A]">
            Bảng so sánh tổng quan
          </h2>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="flex items-center gap-1.5 rounded-xl border border-[#E5EAF4] bg-white px-3 py-1.5 text-xs font-medium text-[#667085] transition-colors hover:border-[#D7CCFF] hover:bg-[#F7F9FF] hover:text-[#7357FF]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Xuất CSV</span>
        </button>
      </div>

      {/* Phone: sort picker + one card per channel (the 5-column table cannot fit) */}
      <div className="sm:hidden">
        <div className="flex items-center gap-2 border-b border-[#E5EAF4] px-4 py-2.5">
          <span aria-hidden="true" className="shrink-0 text-xs font-medium text-[#667085]">Sắp xếp</span>
          <SelectMenu
            value={sortKey && sortDir ? `${sortKey}:${sortDir}` : ""}
            options={[
              ...MOBILE_SORTS,
              ...(!(sortKey && sortDir) ? [["", "Thứ tự mặc định"] as const] : []),
              ...(sortKey && sortDir && !MOBILE_SORTS.some(([value]) => value === `${sortKey}:${sortDir}`) ? [[`${sortKey}:${sortDir}`, "Theo cột (bảng desktop)"] as const] : []),
            ]}
            onChange={(value) => {
              const [key, dir] = value.split(":") as [SortKey, SortDirection];
              setSortKey(key || null);
              setSortDir(dir || null);
            }}
            label="Sắp xếp kênh"
            size="md"
            className="flex-1"
          />
        </div>
        <ul className="divide-y divide-[#F1F4FF]">
          {waiting.slice(0, WAITING_ROWS).map(link => (
            <li key={link} className="flex items-center gap-3 px-4 py-3 text-sm text-[#98A2B3]">
              <span className="min-w-0 flex-1 truncate">{link}</span><WaitingPill />
            </li>
          ))}
          {moreWaiting > 0 && <li className="px-4 py-3 text-xs text-[#667085]">và {moreWaiting} link khác đang chờ</li>}
          {visibleChannels.map((channel) => {
            const isBest = best30Id === channel.id && channels.length >= 2;
            return (
              <li key={channel.id} className={`px-4 py-3 ${isBest ? "bg-[#F0FDF4]/70" : ""}`}>
                <div className="flex items-center gap-3">
                  <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-[#E5EAF4] bg-[#F1F4FF]">
                    {channel.logo_url ? (
                      <Image src={channel.logo_url} alt="" fill className="object-cover" sizes="36px" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#EEE9FF] text-xs font-bold text-[#7357FF]">
                        {channel.title.charAt(0)}
                      </div>
                    )}
                  </div>
                  <a
                    href={channel.channel_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 truncate text-sm font-bold text-[#20263A] hover:text-[#7357FF]"
                  >
                    {channel.title}
                  </a>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                      hasVidiqData(channel)
                        ? isBest
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-500"
                    }`}
                    title={`Views 30 ngày: ${channel.views30Days.toLocaleString("vi-VN")}`}
                  >
                    {isLoading(channel) ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <TrendingUp className="h-3 w-3" />}
                    {views30Days(channel)}
                  </span>
                  {canEdit && (
                    <ActionMenu
                      items={[
                        {
                          label: "Xóa khỏi nhóm",
                          icon: <Trash2 className="h-4 w-4" />,
                          onClick: () => setDeletingChannel({ id: channel.id, title: channel.title }),
                          variant: "destructive",
                        },
                      ]}
                    />
                  )}
                </div>
                <dl className="mt-2 grid grid-cols-3 gap-2 pl-12 text-xs">
                  {([
                    ["Tổng views", channel.viewCount],
                    ["Video", channel.videoCount],
                    ["Subscriber", channel.subscriberCount],
                  ] as const).map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[12px] text-[#667085]">{label}</dt>
                      <dd className="font-mono font-semibold tabular-nums text-[#20263A]" title={value.toLocaleString("vi-VN")}>
                        {formatNumber(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
          {moreRows && <li ref={mobileSentinel} className="flex items-center gap-3 px-4 py-3" aria-hidden="true"><Bone className="h-9 w-9 rounded-full" /><Bone className="h-4 w-40" /></li>}
        </ul>
      </div>

      {/* Table Container */}
      <div className="hidden overflow-x-auto overflow-y-visible sm:block">
        <table className="compare-table w-full table-fixed text-sm">
          <colgroup>
            <col className={canEdit ? "w-[30%]" : "w-[32%]"} />
            <col className={canEdit ? "w-[16%]" : "w-[17%]"} />
            <col className={canEdit ? "w-[16%]" : "w-[17%]"} />
            <col className={canEdit ? "w-[16%]" : "w-[17%]"} />
            <col className={canEdit ? "w-[16%]" : "w-[17%]"} />
            {canEdit && <col className="w-[6%]" />}
          </colgroup>
          <thead>
            <tr className="border-b border-[#E5EAF4] bg-[#F7F9FF]">
              <SortHeader label="Kênh" sortKeyName="title" icon={Users} align="left" />
              <SortHeader label="Tổng Views" sortKeyName="viewCount" icon={Eye} />
              <SortHeader label="Số Video" sortKeyName="videoCount" icon={Video} />
              <SortHeader label="Subscriber" sortKeyName="subscriberCount" icon={Users} />
              <SortHeader label="Views (30 ngày)" sortKeyName="views30Days" icon={TrendingUp} />
              {canEdit && <th className="w-12 px-3 py-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F4FF]">
            {waiting.slice(0, WAITING_ROWS).map(link => (
              <tr key={link} className="text-xs text-[#98A2B3]">
                <td colSpan={4} className="truncate px-5 py-3.5">{link}</td>
                <td className="px-4 py-3.5 text-right"><WaitingPill /></td>
                {canEdit && <td />}
              </tr>
            ))}
            {moreWaiting > 0 && <tr><td colSpan={6} className="px-5 py-3 text-xs text-[#667085]">và {moreWaiting} link khác đang chờ</td></tr>}
            {visibleChannels.map((channel) => {
              const isBest = best30Id === channel.id && channels.length >= 2;
              return (
                <tr
                  key={channel.id}
                  className={`group transition-colors ${
                    isBest ? "bg-[#F0FDF4]/70 hover:bg-[#DCFCE7]/60" : "hover:bg-[#F7F9FF]"
                  }`}
                >
                  {/* Channel Name & Logo */}
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="relative shrink-0">
                        <div className="relative h-8.5 w-8.5 overflow-hidden rounded-full border border-[#E5EAF4] bg-[#F1F4FF]">
                          {channel.logo_url ? (
                            <Image
                              src={channel.logo_url}
                              alt={channel.title}
                              fill
                              className="object-cover"
                              sizes="34px"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-[#EEE9FF] text-xs font-bold text-[#7357FF]">
                              {channel.title.charAt(0)}
                            </div>
                          )}
                        </div>

                      </div>

                      <div className="min-w-0 flex-1">
                        <a
                          href={channel.channel_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-xs font-bold text-[#20263A] transition-colors hover:text-[#7357FF]"
                        >
                          <span className="truncate">{channel.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                        </a>
                      </div>
                    </div>
                  </td>

                  {/* Tổng Views */}
                  <td
                    className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs font-medium text-[#20263A] tabular-nums"
                    title={channel.viewCount.toLocaleString("vi-VN")}
                  >
                    {formatNumber(channel.viewCount)}
                  </td>

                  {/* Số Video */}
                  <td
                    className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs font-medium text-[#20263A] tabular-nums"
                    title={channel.videoCount.toLocaleString("vi-VN")}
                  >
                    {formatNumber(channel.videoCount)}
                  </td>

                  {/* Subscriber */}
                  <td
                    className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs font-medium text-[#20263A] tabular-nums"
                    title={channel.subscriberCount.toLocaleString("vi-VN")}
                  >
                    {formatNumber(channel.subscriberCount)}
                  </td>

                  {/* Views 30 ngày */}
                  <td className="whitespace-nowrap px-4 py-3.5 text-right">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                        hasVidiqData(channel)
                          ? isBest
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                      title={channel.views30Days.toLocaleString("vi-VN")}
                    >
                      {isLoading(channel) ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <TrendingUp className="h-3 w-3" />}
                      {views30Days(channel)}
                    </span>
                  </td>

                  {/* Actions */}
                  {canEdit && (
                    <td className="relative overflow-visible px-3 py-3.5 text-center">
                      <ActionMenu
                        items={[
                          {
                            label: "Xóa khỏi nhóm",
                            icon: <Trash2 className="h-4 w-4" />,
                            onClick: () => setDeletingChannel({ id: channel.id, title: channel.title }),
                            variant: "destructive",
                          },
                        ]}
                      />
                    </td>
                  )}
                </tr>
              );
            })}
            {moreRows && <tr ref={tableSentinel} aria-hidden="true"><td colSpan={6} className="px-4 py-3"><div className="flex items-center gap-3"><Bone className="h-9 w-9 rounded-full" /><Bone className="h-4 w-48" /><Bone className="ml-auto h-4 w-20" /></div></td></tr>}
          </tbody>
        </table>
      </div>

      {/* Show more toggle */}
      {hasHiddenChannels && (
        <div className="flex justify-center border-t border-[#E5EAF4] px-4 py-2.5">
          <button
            type="button"
            onClick={() => setShowAllChannels((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7357FF] hover:text-[#6042EC]"
          >
            {showAllChannels ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {showAllChannels ? "Thu gọn danh sách" : `Xem đầy đủ ${channels.length} kênh`}
          </button>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deletingChannel}
        onClose={() => setDeletingChannel(null)}
        onConfirm={handleConfirmDelete}
        isLoading={isPending}
        title="Xóa kênh khỏi nhóm"
        description={`Bạn có chắc chắn muốn xóa kênh "${deletingChannel?.title}" khỏi nhóm so sánh này?`}
        confirmText="Xóa kênh"
      />
    </div>
  );
}
