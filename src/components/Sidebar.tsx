"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  LogOut,
  ChevronRight,
  Shield,
  FolderKanban,
  Tags,
  PanelLeftClose,
  X,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { getGroupVisual } from "@/lib/groupTheme";
import BrandMark from "@/components/BrandMark";

interface CompareGroup {
  id: string;
  name: string;
  icon?: string | null;
  accessRole?: "OWNER" | "EDITOR" | "VIEWER";
}

type SessionUserWithRole = {
  role?: string;
};

export default function Sidebar({
  groups,
  onToggle,
  className = "",
  drawer = false,
}: {
  groups: CompareGroup[];
  onToggle?: () => void;
  className?: string;
  /** Rendered as the phone/tablet off-canvas drawer. */
  drawer?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const isAdmin = (session?.user as SessionUserWithRole | undefined)?.role === "ADMIN";

  const handleSignOut = async () => {
    await signOut({ redirect: false });
    router.replace("/login");
    router.refresh();
  };

  return (
    <aside
      id="app-sidebar"
      aria-label="Điều hướng chính"
      {...(drawer ? { role: "dialog", "aria-modal": true } : {})}
      className={`${className} fixed left-0 top-0 z-50 flex h-dvh w-72 max-w-[85vw] flex-col lg:z-40 lg:h-screen lg:w-64 border-r border-[#E5EAF4] bg-white text-[#20263A] shadow-[2px_0_12px_rgba(32,38,58,0.03)]`}
    >
      {/* Brand Header */}
      <div className="flex items-center gap-3 border-b border-[#E5EAF4] px-5 py-4">
        <BrandMark className="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-bold tracking-tight text-[#20263A]">
            Channel Compare
          </h1>
        </div>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            autoFocus={drawer}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#667085] transition-colors hover:bg-[#F1F4FF] hover:text-[#7357FF] lg:h-8 lg:w-8"
            title={drawer ? "Đóng menu" : "Thu gọn sidebar"}
            aria-label={drawer ? "Đóng menu" : "Thu gọn sidebar"}
          >
            {drawer ? <X className="h-5 w-5" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Main Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {/* Dashboard Link */}
        <Link
          href="/dashboard"
          className={`group mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
            pathname === "/dashboard"
              ? "bg-[#EEE9FF] text-[#7357FF] font-semibold shadow-xs"
              : "text-[#667085] hover:bg-[#F7F9FF] hover:text-[#20263A]"
          }`}
        >
          <LayoutDashboard
            className={`h-[18px] w-[18px] transition-colors ${
              pathname === "/dashboard" ? "text-[#7357FF]" : "text-[#667085] group-hover:text-[#20263A]"
            }`}
          />
          Dashboard
        </Link>

        {isAdmin && (
          <Link
            href="/admin"
            className={`group mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
              pathname === "/admin"
                ? "bg-[#EEE9FF] text-[#7357FF] font-semibold shadow-xs"
                : "text-[#667085] hover:bg-[#F7F9FF] hover:text-[#20263A]"
            }`}
          >
            <Shield
              className={`h-[18px] w-[18px] transition-colors ${
                pathname === "/admin" ? "text-[#7357FF]" : "text-[#667085] group-hover:text-[#20263A]"
              }`}
            />
            Quản trị viên
          </Link>
        )}

        {isAdmin && (
          <Link
            href="/admin/groups"
            className={`group mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
              pathname === "/admin/groups"
                ? "bg-[#EEE9FF] text-[#7357FF] font-semibold shadow-xs"
                : "text-[#667085] hover:bg-[#F7F9FF] hover:text-[#20263A]"
            }`}
          >
            <FolderKanban
              className={`h-[18px] w-[18px] transition-colors ${
                pathname === "/admin/groups" ? "text-[#7357FF]" : "text-[#667085] group-hover:text-[#20263A]"
              }`}
            />
            Tất cả nhóm
          </Link>
        )}

        {isAdmin && (
          <Link
            href="/admin/tags"
            className={`group mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
              pathname === "/admin/tags"
                ? "bg-[#EEE9FF] text-[#7357FF] font-semibold shadow-xs"
                : "text-[#667085] hover:bg-[#F7F9FF] hover:text-[#20263A]"
            }`}
          >
            <Tags
              className={`h-[18px] w-[18px] transition-colors ${
                pathname === "/admin/tags" ? "text-[#7357FF]" : "text-[#667085] group-hover:text-[#20263A]"
              }`}
            />
            Quản lý tag
          </Link>
        )}

        {/* Groups Section */}
        <div className="mt-5">
          <div className="flex items-center justify-between px-3 mb-2">
            <p className="text-[12px] font-bold uppercase tracking-wider text-[#8A94A6]">
              Nhóm so sánh
            </p>
            <span className="rounded-full bg-[#F1F4FF] px-2 py-0.5 text-[12px] font-bold text-[#667085]">
              {groups.length}
            </span>
          </div>

          <div className="max-h-[calc(100vh-270px)] space-y-1 overflow-y-auto pr-1">
            {groups.length === 0 && (
              <p className="px-3 py-3 text-xs italic text-[#8A94A6]">
                Chưa có nhóm nào
              </p>
            )}

            {groups.map((group) => {
              const isActive = pathname === `/group/${group.id}`;
              const isOwner = group.accessRole === "OWNER" || !group.accessRole;
              // Visual icon & color
              const { Icon, gradient } = getGroupVisual(group);

              return (
                <Link
                  key={group.id}
                  href={`/group/${group.id}`}
                  className={`group relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-all duration-150 ${
                    isActive
                      ? "bg-[#EEE9FF] font-semibold text-[#7357FF]"
                      : "text-[#475467] hover:bg-[#F7F9FF] hover:text-[#20263A]"
                  }`}
                >
                  {/* Active vertical pill indicator */}
                  {isActive && (
                    <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#7357FF]" />
                  )}

                  {/* Group colored icon: 28px */}
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${gradient} text-white shadow-xs transition-transform duration-150 group-hover:scale-105`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>

                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {group.name}
                  </span>

                  {/* Only shared groups need a badge; owning a group is the default. */}
                  {!isOwner && (
                    <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[12px] font-semibold text-emerald-700">
                      Chia sẻ
                    </span>
                  )}

                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 transition-all ${
                      isActive
                        ? "text-[#7357FF] opacity-100"
                        : "text-[#98A2B3] opacity-0 group-hover:opacity-100"
                    }`}
                  />
                </Link>
              );
            })}
          </div>
        </div>
      </nav>

      {/* User Session & Sign Out */}
      <div className="border-t border-[#E5EAF4] p-3">
        <div className="flex items-center justify-between rounded-xl bg-[#F7F9FF] p-2.5">
          <div className="min-w-0 flex-1 pr-2">
            <p className="truncate text-xs font-semibold text-[#20263A]">
              {session?.user?.name || "Người dùng"}
            </p>
            <p className="truncate text-[12px] text-[#667085]">
              {session?.user?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#667085] transition-colors hover:bg-rose-50 hover:text-rose-600"
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
