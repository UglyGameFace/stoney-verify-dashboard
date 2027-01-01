"use client";

import { useEffect } from "react";

const TAB_ALIASES: Record<string, string> = {
  ticket: "tickets",
  tickets: "tickets",
  queue: "tickets",
  "test-ticket": "tickets",
  "test-ticket-flow": "tickets",
  account: "account",
  profile: "account",
  home: "home",
  setup: "home",
};

function normalize(value: string | null | undefined): string {
  return String(value || "").trim().toLowerCase().replace(/^#/, "");
}

function readRequestedTab(): string {
  if (typeof window === "undefined") return "";

  const params = new URLSearchParams(window.location.search || "");
  const queryTab = normalize(params.get("tab") || params.get("view") || params.get("section"));
  const hashTab = normalize(window.location.hash || "");

  return TAB_ALIASES[queryTab] || TAB_ALIASES[hashTab] || "";
}

// Only the member dashboard still has in-page tabs. Never search or
// click arbitrary buttons on staff pages, including when switching routes.
export default function useDashboardTab(activateTab: (tab: string) => void) {
  useEffect(() => {
    const sync = () => activateTab(readRequestedTab() || "home");
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, [activateTab]);
}
