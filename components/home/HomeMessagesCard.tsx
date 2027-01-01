"use client";

import useNearViewport from "./useNearViewport";
import { useCallback, useEffect, useState } from "react";
import type { AnalyticsSnapshot } from "@/lib/analyticsLive";

// Home "Messages this week" card (revamp Slice 4 copy/wiring fix).
// Slice 1 left this as a designed empty state because no endpoint
// reported message volume; Slice 3 landed exactly that endpoint, so
// the card now loads the real 7-day analytics snapshot (the bot's own
// counted aggregates, via the analytics_snapshot command) without
// blocking the server-rendered Home around it. States stay honest:
// loading, counted-but-empty, and unavailable each say so.

type CardState = "loading" | "ready" | "empty" | "unavailable";

const DAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

export default function HomeMessagesCard() {
  const { ref, near } = useNearViewport();
  const [state, setState] = useState<CardState>("loading");
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const res = await fetch("/api/dashboard/analytics?days=7", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        snapshot?: AnalyticsSnapshot;
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setState(json.snapshot.status === "ok" ? "ready" : json.snapshot.status === "empty" ? "empty" : "unavailable");
    } catch {
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    if (near) void load();
  }, [load, near]);

  const series = snapshot?.series || [];
  const max = Math.max(1, ...series.map((day) => day.messages));

  return (
    <section ref={ref} className="ds-home-chart ds-card" aria-label="Messages this week">
      <div className="ds-card-head">
        <div>
          <h3 className="ds-card-title">Messages this week</h3>
          <div className="ds-card-sub">Across all text channels</div>
        </div>
        {state === "ready" && snapshot ? (
          <span className="ds-tag on">{snapshot.kpis.messages.toLocaleString("en-US")} messages</span>
        ) : null}
      </div>
      {state === "loading" ? (
        <p className="ds-empty-note">
          <span className="ds-pulse-dot" /> Counting this week&apos;s messages…
        </p>
      ) : null}
      {state === "unavailable" ? (
        <p className="ds-empty-note">
          <strong>Couldn&apos;t load just now.</strong> Message activity comes from the bot&apos;s analytics
          — when it answers, the real count shows here.{" "}
          <button type="button" className="ds-btn small" onClick={() => void load()}>
            Retry
          </button>
        </p>
      ) : null}
      {state === "empty" ? (
        <p className="ds-empty-note">
          <strong>Still counting.</strong> Analytics count from when the feature went live and never
          backfill — once a day or two is counted, this week&apos;s messages show here.
        </p>
      ) : null}
      {state === "ready" && snapshot ? (
        <>
          <div className="ds-home-bars" aria-hidden="true">
            {series.map((day) => {
              const date = new Date(`${day.day}T00:00:00Z`);
              const initial = DAY_INITIALS[(date.getUTCDay() + 6) % 7] || "";
              return (
                <span key={day.day} className="ds-home-bar-wrap" title={`${day.day}: ${day.messages} messages`}>
                  <span
                    className="ds-home-bar"
                    style={{ height: `${Math.max(4, Math.round((day.messages / max) * 100))}%` }}
                  />
                  <span className="ds-home-bar-day">{initial}</span>
                </span>
              );
            })}
          </div>
          <p className="ds-ana-note">
            {snapshot.kpis.joins.toLocaleString("en-US")} joined · {snapshot.kpis.leaves.toLocaleString("en-US")}{" "}
            left this week. Full detail on the Analytics page.
          </p>
        </>
      ) : null}
    </section>
  );
}
