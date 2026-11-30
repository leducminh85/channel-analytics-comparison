"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { CirclePlay, Menu, PanelLeftOpen } from "lucide-react";
import Sidebar from "@/components/Sidebar";

const sidebarStorageKey = "channelCompare.sidebarOpen";
const sidebarChangeEvent = "channelCompare.sidebarChanged";
function subscribeSidebar(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(sidebarChangeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(sidebarChangeEvent, onChange);
  };
}
let sidebarFallback = true;
function getSidebarSnapshot() {
  try { return window.localStorage.getItem(sidebarStorageKey) !== "false"; }
  catch { return sidebarFallback; }
}
function getServerSidebarSnapshot() { return true; }

interface CompareGroup {
  id: string;
  name: string;
  icon?: string | null;
  accessRole?: "OWNER" | "EDITOR" | "VIEWER";
}

export default function AppShell({
  groups,
  children,
}: {
  groups: CompareGroup[];
  children: React.ReactNode;
}) {
  // Desktop (lg+): docked sidebar whose open state is remembered.
  // Below lg: off-canvas drawer that starts closed and closes on navigation.
  const sidebarOpen = useSyncExternalStore(subscribeSidebar, getSidebarSnapshot, getServerSidebarSnapshot);
  const pathname = usePathname();
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath === pathname;
  const closeDrawer = () => setDrawerPath(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setDrawerPath(null); };
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onResize = () => { if (desktop.matches) setDrawerPath(null); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onResize);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onResize);
    };
  }, [drawerOpen]);

  const toggleSidebar = () => {
    if (!window.matchMedia("(min-width: 1024px)").matches) { closeDrawer(); return; }
    sidebarFallback = !sidebarOpen;
    try { window.localStorage.setItem(sidebarStorageKey, String(sidebarFallback)); }
    catch { /* Keep the toggle usable when browser storage is unavailable. */ }
    window.dispatchEvent(new Event(sidebarChangeEvent));
  };

  // Hidden on phones unless the drawer is open; hidden on desktop when collapsed.
  const sidebarVisibility = `${drawerOpen ? "" : "max-lg:hidden"} ${sidebarOpen ? "" : "lg:hidden"}`;

  return (
    <div className="flex min-h-screen bg-[#F7F9FF]">
      {/* Phone/tablet top bar */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-[#E5EAF4] bg-white/95 px-3 backdrop-blur-sm lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerPath(pathname)}
          aria-label="Mở menu"
          aria-expanded={drawerOpen}
          aria-controls="app-sidebar"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-[#475467] transition-colors hover:bg-[#F1F4FF] hover:text-[#7357FF]"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="flex items-center gap-2 text-sm font-bold text-[#20263A]">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#7357FF] text-white">
            <CirclePlay className="h-4 w-4" />
          </span>
          Channel Compare
        </span>
      </header>

      {drawerOpen && (
        <div aria-hidden="true" onClick={closeDrawer} className="fixed inset-0 z-40 bg-[#20263A]/40 lg:hidden" />
      )}
      {(sidebarOpen || drawerOpen) && (
        <Sidebar groups={groups} onToggle={toggleSidebar} className={sidebarVisibility} drawer={drawerOpen} />
      )}
      {!sidebarOpen && (
        <button
          type="button"
          onClick={toggleSidebar}
          className="fixed left-4 top-4 z-50 hidden h-9 w-9 items-center justify-center rounded-xl border border-[#E5EAF4] bg-white text-[#667085] shadow-xs transition-colors hover:border-[#D7CCFF] hover:bg-[#EEE9FF] hover:text-[#7357FF] lg:flex"
          title="Hiện sidebar"
          aria-label="Hiện sidebar"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      )}
      <main
        className={`min-w-0 flex-1 overflow-hidden px-4 pb-6 pt-[4.5rem] sm:px-6 sm:pt-20 lg:px-8 lg:pb-8 transition-[margin] duration-200 ${
          sidebarOpen ? "lg:ml-64 lg:pt-8" : "lg:ml-0 lg:pt-16"
        }`}
      >
        {children}
      </main>
    </div>
  );
}
