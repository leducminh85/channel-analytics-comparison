"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Plus, GitCompareArrows, ArrowRight, Video, Users } from "lucide-react";
import CreateGroupModal from "@/components/CreateGroupModal";
import GroupActionMenu from "@/components/GroupActionMenu";
import { getGroupVisual } from "@/lib/groupTheme";
import ProgressiveList from "@/components/ProgressiveList";
import { Bone } from "@/components/Skeleton";

const cardPlaceholder = [0, 1, 2].map(card => (
  <div key={card} className="space-y-4 rounded-2xl border border-[#E5EAF4] bg-white p-5" aria-hidden="true">
    <div className="flex items-center gap-3"><Bone className="h-10 w-10 rounded-xl" /><Bone className="h-4 w-40" /></div>
    <Bone className="h-8 w-28" />
    <Bone className="h-3 w-1/2" />
  </div>
));

interface CompareGroup {
  id: string;
  name: string;
  icon?: string | null;
  createdAt: Date | string;
  accessRole: "OWNER" | "EDITOR" | "VIEWER";
  canEdit: boolean;
  canManageShares: boolean;
  canDelete: boolean;
  owner?: {
    id: string;
    name: string | null;
    email: string | null;
  };
  channels: {
    channel: {
      id: string;
      logo_url: string | null;
      title: string;
      videoCount?: number;
    };
  }[];
}

export default function DashboardClient({
  groups,
  userName,
}: {
  groups: CompareGroup[];
  userName: string;
}) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const myGroups = groups.filter((group) => group.accessRole === "OWNER");
  const sharedGroups = groups.filter((group) => group.accessRole !== "OWNER");

  const uniqueChannels = new Map<string, number>();
  groups.forEach((group) => {
    group.channels?.forEach((groupChannel) => {
      if (groupChannel.channel.id && !uniqueChannels.has(groupChannel.channel.id)) {
        uniqueChannels.set(groupChannel.channel.id, groupChannel.channel.videoCount || 0);
      }
    });
  });
  const totalChannels = uniqueChannels.size;
  let totalVideos = 0;
  uniqueChannels.forEach((count) => {
    totalVideos += count;
  });

  const renderGroupCard = (group: CompareGroup) => {
    const channelCount = group.channels?.length || 0;
    const logos = (group.channels?.map((gc) => gc.channel.logo_url).filter(Boolean) as string[]) || [];
    const { Icon, gradient } = getGroupVisual(group);

    return (
      <div
        key={group.id}
        className="group relative flex flex-col justify-between rounded-2xl border border-[#E5EAF4] bg-white p-4.5 shadow-[0_2px_8px_rgba(32,38,58,0.03)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D7CCFF] hover:shadow-[0_8px_20px_rgba(115,87,255,0.08)]"
      >
        <Link href={`/group/${group.id}`} className="absolute inset-0 z-10 rounded-2xl">
          <span className="sr-only">Xem chi tiết {group.name}</span>
        </Link>

        {/* Card Header */}
        <div>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {/* Group icon: 38px */}
              <div
                className={`flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} text-white shadow-xs transition-transform duration-200 group-hover:scale-105`}
              >
                <Icon className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-bold text-[#20263A] transition-colors group-hover:text-[#7357FF]">
                  {group.name}
                </h3>
                {group.accessRole !== "OWNER" && group.owner && (
                  <p className="truncate text-[12px] font-medium text-[#667085]">
                    Chia sẻ bởi {group.owner.name || group.owner.email || "chủ"}
                  </p>
                )}
              </div>
            </div>

            {(group.canEdit || group.canManageShares || group.canDelete) && (
              <div className="relative z-20 shrink-0">
                <GroupActionMenu
                  groupId={group.id}
                  groupName={group.name}
                  currentIcon={group.icon}
                  canEdit={group.canEdit}
                  canManageShares={group.canManageShares}
                  canDelete={group.canDelete}
                />
              </div>
            )}
          </div>
        </div>

        {/* Card Footer */}
        <div className="mt-3 flex items-center justify-between border-t border-[#F1F4FF] pt-3">
          <div className="flex items-center gap-2.5">
            {logos.length > 0 ? (
              <div className="flex -space-x-1.5 overflow-hidden">
                {logos.slice(0, 4).map((logo, index) => (
                  <div
                    key={index}
                    className="relative inline-block h-6.5 w-6.5 shrink-0 overflow-hidden rounded-full border border-white ring-1 ring-[#E5EAF4]"
                  >
                    <Image src={logo} alt="" fill className="object-cover" sizes="26px" />
                  </div>
                ))}
                {logos.length > 4 && (
                  <div className="flex h-6.5 w-6.5 items-center justify-center rounded-full bg-[#F1F4FF] text-[12px] font-bold text-[#667085] ring-1 ring-white">
                    +{logos.length - 4}
                  </div>
                )}
              </div>
            ) : null}

            <span className="whitespace-nowrap rounded-lg bg-[#F7F9FF] px-2 py-0.5 text-xs font-semibold text-[#667085]">
              {channelCount} kênh
            </span>
          </div>

          <div className="flex items-center gap-1 text-xs font-semibold text-[#7357FF] opacity-0 transition-opacity group-hover:opacity-100">
            Chi tiết
            <ArrowRight className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#20263A]">
            Dashboard
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="flex items-center gap-2 rounded-xl bg-[#7357FF] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#7357FF]/20 transition-all hover:bg-[#6042EC] hover:shadow-md hover:shadow-[#7357FF]/30 active:scale-[0.98]"
        >
          <Plus className="h-4 w-4" />
          Tạo Group mới
        </button>
      </div>

      {/* Compact Stat Cards (3 columns) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        {/* Stat 1: Nhóm so sánh */}
        <div className="flex items-center gap-3.5 rounded-2xl border border-[#E5EAF4] bg-white p-4 shadow-[0_2px_8px_rgba(32,38,58,0.02)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEE9FF] text-[#7357FF]">
            <GitCompareArrows className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xl font-extrabold text-[#20263A] tabular-nums">
              {groups.length}
            </p>
            <p className="text-xs font-medium text-[#667085]">Nhóm so sánh</p>
          </div>
        </div>

        {/* Stat 2: Kênh đang theo dõi */}
        <div className="flex items-center gap-3.5 rounded-2xl border border-[#E5EAF4] bg-white p-4 shadow-[0_2px_8px_rgba(32,38,58,0.02)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#D1FAE5] text-[#059669]">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xl font-extrabold text-[#20263A] tabular-nums">
              {totalChannels}
            </p>
            <p className="text-xs font-medium text-[#667085]">Kênh đang theo dõi</p>
          </div>
        </div>

        {/* Stat 3: Tổng số video */}
        <div className="flex items-center gap-3.5 rounded-2xl border border-[#E5EAF4] bg-white p-4 shadow-[0_2px_8px_rgba(32,38,58,0.02)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706]">
            <Video className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xl font-extrabold text-[#20263A] tabular-nums">
              {totalVideos > 0 ? totalVideos.toLocaleString("vi-VN") : "0"}
            </p>
            <p className="text-xs font-medium text-[#667085]">Tổng số video</p>
          </div>
        </div>
      </div>

      {/* Groups List */}
      <div className="space-y-6 pt-2">
        {groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] bg-white py-14 px-6 text-center shadow-xs">
            <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEE9FF] text-[#7357FF]">
              <GitCompareArrows className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-bold text-[#20263A]">
              Bạn chưa có nhóm so sánh nào
            </h3>
            <p className="mt-1 text-xs text-[#667085]">
              Bắt đầu tạo nhóm để so sánh chỉ số của nhiều kênh YouTube cùng lúc
            </p>
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="mt-4 flex items-center gap-1.5 rounded-xl bg-[#7357FF] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#6042EC]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tạo Group ngay
            </button>
          </div>
        ) : (
          <>
            {/* My Groups Section */}
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                  Nhóm của tôi ({myGroups.length})
                </h2>
              </div>
              {myGroups.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E5EAF4] bg-white p-6 text-center text-xs text-[#667085]">
                  Bạn chưa sở hữu nhóm nào.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  <ProgressiveList items={myGroups} itemKey={group => group.id} render={renderGroupCard} placeholder={cardPlaceholder} placeholderClassName="col-span-full grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3" />
                </div>
              )}
            </section>

            {/* Shared Groups Section */}
            {sharedGroups.length > 0 && (
              <section className="pt-2">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                    Được chia sẻ với tôi ({sharedGroups.length})
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  <ProgressiveList items={sharedGroups} itemKey={group => group.id} render={renderGroupCard} placeholder={cardPlaceholder} placeholderClassName="col-span-full grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3" />
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <CreateGroupModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </div>
  );
}
