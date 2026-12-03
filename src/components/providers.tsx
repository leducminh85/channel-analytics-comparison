"use client";

import { SessionProvider } from "next-auth/react";
import { ReactNode, useEffect } from "react";

const RELOAD_KEY = "stale-deployment-reload-at";
const RELOAD_COOLDOWN_MS = 30_000;

// A tab opened before a redeploy still calls server actions by the IDs of the old build. The
// server then answers 404 with `x-nextjs-action-not-found: 1` and every panel shows "Không tải
// được dữ liệu". Reload the page once so the tab picks up the new build; the cooldown stops a
// reload loop if the action is really missing.
function useReloadOnStaleDeployment() {
  useEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (response.headers.get("x-nextjs-action-not-found") === "1") {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
        if (Date.now() - last > RELOAD_COOLDOWN_MS) {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      }
      return response;
    };
    return () => { window.fetch = originalFetch; };
  }, []);
}

export const Providers = ({ children }: { children: ReactNode }) => {
  useReloadOnStaleDeployment();
  return <SessionProvider>{children}</SessionProvider>;
};
