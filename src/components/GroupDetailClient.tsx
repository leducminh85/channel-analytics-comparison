"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, BarChart2, Film, ChevronUp, X, Tags, ShieldCheck } from "lucide-react";
import GroupActionMenu from "@/components/GroupActionMenu";
import AddChannelForm from "@/components/AddChannelForm";
import ChannelSetupStatus, { useChannelSetup } from "@/components/ChannelSetupStatus";
import CompareTable from "@/components/CompareTable";
import ChannelVideoLibrary from "@/components/ChannelVideoLibrary";
import GroupTagsPanel from "@/components/GroupTagsPanel";
import ViewsChart from "@/components/ViewsChart";
import MonthlyComparisonTable from "@/components/MonthlyComparisonTable";
import MonthlyViewsChart from "@/components/MonthlyViewsChart";
import { getGroupVisual } from "@/lib/groupTheme";
import type { MonthlyComparisonSettings } from "@/app/actions/monthlyComparisonSettingsActions";

type DailyStat = {
  date_str: string;
  views: number;
  views_change: number;
  subscribers: number;
  subscribers_change: number;
};

type MonthlyStat = {
  month: string;
  views_gained: number;
};

type Channel = {
  id: string;
  channel_id: string;
  channel_url: string;
  title: string;
  logo_url: string | null;
  subscriberCount: number;
  videoCount: number;
  viewCount: number;
  uploadFrequency: string | null;
  views30Days: number;
  dailyStats: DailyStat[];
  monthlyStats: MonthlyStat[];
};

interface GroupDetailClientProps {
  group: {
    id: string;
    name: string;
    icon: string | null;
    canEdit: boolean;
    canManageShares: boolean;
    canDelete: boolean;
    /** An admin opened another user's group: read-only. */
    viewingAsAdmin?: boolean;
    owner?: { id: string; name: string | null; email: string | null } | null;
  };
  channels: Channel[];
  monthlyComparisonSettings: MonthlyComparisonSettings;
}

export default function GroupDetailClient({
  group,
  channels,
  monthlyComparisonSettings,
}: GroupDetailClientProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "videos" | "topics">("overview");
  const [isAddChannelOpen, setIsAddChannelOpen] = useState(false);

  const setup = useChannelSetup(group.id, channels.map(channel => channel.id).join());

  const { Icon, gradient } = getGroupVisual(group);
  const hasMonthlyStats = channels.some((c) => c.monthlyStats && c.monthlyStats.length > 0);

  return (
    <div className="space-y-6 max-w-full overflow-clip">
      {/* Top Breadcrumb & Header */}
      <div>
        <Link
          href={group.viewingAsAdmin ? `/admin/groups?owner=${group.owner?.id ?? ""}` : "/dashboard"}
          className="mb-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#667085] transition-colors hover:text-[#7357FF]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {group.viewingAsAdmin ? "Quay lại Tất cả nhóm" : "Quay lại Dashboard"}
        </Link>

        {group.viewingAsAdmin && (
          <div role="status" className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#D7CCFF] bg-[#F5F2FF] px-3.5 py-2.5 text-sm text-[#3B2F8F]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#7357FF]" aria-hidden="true" />
            <p>
              Bạn đang xem nhóm của{" "}
              <Link href={`/admin/groups?owner=${group.owner?.id ?? ""}`} className="font-semibold underline decoration-[#B9A9FF] underline-offset-2 hover:text-[#7357FF]">
                {group.owner?.name || group.owner?.email || "người dùng khác"}
              </Link>
              {group.owner?.name && group.owner.email ? <span className="text-[#5B4FA8]"> ({group.owner.email})</span> : null}
              {" "}với quyền quản trị, chỉ xem, không chỉnh sửa.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Left: Group Icon + Title + Count */}
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} text-white shadow-xs`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="truncate text-xl sm:text-2xl font-extrabold text-[#20263A] tracking-tight">
                  {group.name}
                </h1>
                <span className="shrink-0 rounded-full bg-[#EEE9FF] px-2.5 py-0.5 text-xs font-bold text-[#7357FF]">
                  {channels.length} kênh
                </span>
              </div>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2.5">
            {group.canEdit && (
              <button
                type="button"
                onClick={() => setIsAddChannelOpen((prev) => !prev)}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                  isAddChannelOpen
                    ? "border border-[#E5EAF4] bg-white text-[#20263A] hover:bg-[#F7F9FF]"
                    : "bg-[#7357FF] text-white shadow-xs shadow-[#7357FF]/20 hover:bg-[#6042EC]"
                }`}
              >
                {isAddChannelOpen ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Thu gọn form
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Thêm kênh
                  </>
                )}
              </button>
            )}

            {(group.canEdit || group.canManageShares || group.canDelete) && (
              <div className="flex items-center rounded-xl border border-[#E5EAF4] bg-white p-1 shadow-xs">
                <GroupActionMenu
                  groupId={group.id}
                  groupName={group.name}
                  currentIcon={group.icon}
                  redirectToDashboard={true}
                  canEdit={group.canEdit}
                  canManageShares={group.canManageShares}
                  canDelete={group.canDelete}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Add Channel Form */}
      {group.canEdit && isAddChannelOpen && (
        <div className="relative rounded-2xl border border-[#D7CCFF] bg-white p-1 shadow-sm animate-in fade-in zoom-in-98 duration-200">
          <div className="absolute right-4 top-4 z-10">
            <button
              type="button"
              onClick={() => setIsAddChannelOpen(false)}
              className="rounded-lg p-1 text-[#667085] hover:bg-[#F1F4FF] hover:text-[#20263A]"
              title="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <AddChannelForm groupId={group.id} />
        </div>
      )}

      <ChannelSetupStatus setup={setup} />

      {/* Primary Area Tabs: 1) Tổng quan & So sánh, 2) Thư viện video, 3) Chủ đề */}
      <div className="-mx-4 overflow-x-auto border-b border-[#E5EAF4] px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={(event) => { setActiveTab("overview"); event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
            className={`group relative flex flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap px-2 py-3 text-sm font-bold transition-all sm:flex-none sm:px-4 ${
              activeTab === "overview"
                ? "text-[#7357FF]"
                : "text-[#667085] hover:text-[#20263A]"
            }`}
          >
            <BarChart2 className="h-4 w-4" />
            <span>Tổng quan<span className="hidden sm:inline"> & So sánh</span></span>
            {activeTab === "overview" && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full bg-[#7357FF]" />
            )}
          </button>

          <button
            type="button"
            onClick={(event) => { setActiveTab("videos"); event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
            className={`group relative flex flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap px-2 py-3 text-sm font-bold transition-all sm:flex-none sm:px-4 ${
              activeTab === "videos"
                ? "text-[#7357FF]"
                : "text-[#667085] hover:text-[#20263A]"
            }`}
          >
            <Film className="h-4 w-4" />
            <span><span className="hidden sm:inline">Thư viện </span>Video</span>
            {activeTab === "videos" && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full bg-[#7357FF]" />
            )}
          </button>

          <button
            type="button"
            onClick={(event) => { setActiveTab("topics"); event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
            className={`group relative flex flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap px-2 py-3 text-sm font-bold transition-all sm:flex-none sm:px-4 ${
              activeTab === "topics"
                ? "text-[#7357FF]"
                : "text-[#667085] hover:text-[#20263A]"
            }`}
          >
            <Tags className="h-4 w-4" />
            <span>Chủ đề</span>
            {activeTab === "topics" && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full bg-[#7357FF]" />
            )}
          </button>
        </div>
      </div>

      {/* Tab 1: Tổng quan & So sánh */}
      <div className={activeTab === "overview" ? "space-y-6" : "hidden"}>
        {/* Compare Table */}
        <CompareTable
          channels={channels}
          groupId={group.id}
          canEdit={group.canEdit}
          pendingIds={setup.map(channel => channel.id)}
        />

        {/* Empty state prompt to add channel */}
        {channels.length === 0 && group.canEdit && !isAddChannelOpen && (
          <div className="flex justify-center -mt-2">
            <button
              type="button"
              onClick={() => setIsAddChannelOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-[#7357FF] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#6042EC]"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm kênh YouTube ngay
            </button>
          </div>
        )}

        {/* Daily Views Chart */}
        {channels.length > 0 && <ViewsChart channels={channels} groupId={group.id} />}

        {/* Monthly Comparison Table & Chart */}
        {hasMonthlyStats && (
          <>
            <MonthlyComparisonTable
              channels={channels}
              initialSettings={monthlyComparisonSettings}
            />
            <MonthlyViewsChart channels={channels} groupId={group.id} />
          </>
        )}
      </div>

      {/* Tab 2: Thư viện video (Kept mounted so filters/selection stay intact) */}
      <div className={activeTab === "videos" ? "block" : "hidden"}>
        <ChannelVideoLibrary
          channels={channels}
          groupId={group.id}
          canEdit={group.canEdit}
        />
      </div>

      {/* Tab 3: Chủ đề (mounted only while open so it queries lazily) */}
      {activeTab === "topics" && (
        <GroupTagsPanel channels={channels} groupId={group.id} adding={setup.some(channel => channel.step !== "retry")} />
      )}
    </div>
  );
}
