"use client";

import Link from "next/link";
import useNearViewport from "./useNearViewport";
import { useCallback, useEffect, useState } from "react";
import type { LevelingSnapshot } from "@/lib/levelingLive";

// Home "Top of the leaderboard" card (revamp Slice 4). Slice 1 left a
// designed empty state because leveling had no dashboard endpoint;
// Slice 4's leveling_snapshot command is that endpoint, so the card
// now shows the bot's real top three — loaded client-side so Home's
// server render never waits on the bot. The full leaderboard and all
// leveling settings live on the Engagement page.

type CardState = "loading" | "ready" | "empty" | "unavailable";

export default function HomeLeaderboardCard({ engagementHref }: { engagementHref: string }) {
  const { ref, near } = useNearViewport();
  const [state, setState] = useState<CardState>("loading");
  const [snapshot, setSnapshot] = useState<LevelingSnapshot | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const res = await fetch("/api/dashboard/leveling", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        snapshot?: LevelingSnapshot;
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setState(json.snapshot.leaderboard.length ? "ready" : "empty");
    } catch {
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    if (near) void load();
  }, [load, near]);

  const top = (snapshot?.leaderboard || []).slice(0, 3);

  return (
    <section ref={ref} className="ds-home-lead ds-card" aria-label="Top of the leaderboard">
      <div className="ds-card-head">
        <div>
          <h3 className="ds-card-title">Top of the leaderboard</h3>
          <div className="ds-card-sub">Leveling — message &amp; voice XP</div>
        </div>
        {snapshot && !snapshot.settings.enabled ? <span className="ds-tag">Leveling off</span> : null}
      </div>
      {state === "loading" ? (
        <p className="ds-empty-note">
          <span className="ds-pulse-dot" /> Asking the bot for the leaderboard…
        </p>
      ) : null}
      {state === "unavailable" ? (
        <p className="ds-empty-note">
          <strong>Couldn&apos;t load just now.</strong> The leaderboard lives on the Engagement page.{" "}
          <button type="button" className="ds-btn small" onClick={() => void load()}>
            Retry
          </button>
        </p>
      ) : null}
      {state === "empty" ? (
        <p className="ds-empty-note">
          <strong>No ranked members yet.</strong> As members earn XP from messages and voice, the top of
          the leaderboard lands here.
        </p>
      ) : null}
      {state === "ready"
        ? top.map((entry) => (
            <div key={entry.userId} className="ds-lvl-leader-row">
              <span className="ds-lvl-rank">{entry.rank}</span>
              <span className="ds-lvl-leader-main">
                <span className="ds-lvl-leader-name">{entry.name || `member ${entry.userId}`}</span>
                <span className="ds-lvl-bar" aria-hidden="true">
                  <span style={{ width: `${entry.progressPct}%` }} />
                </span>
              </span>
              <span className="ds-lvl-leader-meta">
                Level {entry.level}
                <span className="ds-lvl-leader-sub">{entry.progressPct}% to next</span>
              </span>
            </div>
          ))
        : null}
      <Link href={engagementHref} className="ds-btn small ds-lead-settings">
        Leveling settings
      </Link>
    </section>
  );
}
