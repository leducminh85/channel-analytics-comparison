"use client";

import { useSyncExternalStore } from "react";
import { PanelLeftOpen } from "lucide-react";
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
  const sidebarOpen = useSyncExternalStore(subscribeSidebar, getSidebarSnapshot, getServerSidebarSnapshot);

  const toggleSidebar = () => {
    sidebarFallback = !sidebarOpen;
    try { window.localStorage.setItem(sidebarStorageKey, String(sidebarFallback)); }
    catch { /* Keep the toggle usable when browser storage is unavailable. */ }
    window.dispatchEvent(new Event(sidebarChangeEvent));
  };

  return (
    <div className="flex min-h-screen bg-[#F7F9FF]">
      {sidebarOpen ? (
        <Sidebar groups={groups} onToggle={toggleSidebar} />
      ) : (
        <button
          type="button"
          onClick={toggleSidebar}
          className="fixed left-4 top-4 z-50 flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5EAF4] bg-white text-[#667085] shadow-xs transition-colors hover:border-[#D7CCFF] hover:bg-[#EEE9FF] hover:text-[#7357FF]"
          title="Hiện sidebar"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      )}
      <main
        className={`flex-1 min-w-0 overflow-hidden p-4 sm:p-6 lg:p-8 transition-[margin] duration-200 ${
          sidebarOpen ? "ml-64" : "ml-0 pt-16"
        }`}
      >
        {children}
      </main>
    </div>
  );
}
