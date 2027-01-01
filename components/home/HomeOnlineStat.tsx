"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadHomeSnapshot } from "./homeSnapshot";

// Home "Online now" stat. Until the bot ran with the presences intent
// this tile was hardcoded to "— / Presence unavailable" — no data
// source existed. Now it reads counts.online from the same
// members_snapshot as the Members tile (shared fetch, see
// homeSnapshot.ts). The bot reports online as null when presence data
// doesn't exist, and only then does the tile say unavailable — a real
// 0 (empty server) renders as 0. Members set to Invisible count as
// offline, exactly as Discord shows them to everyone.

type StatState = "loading" | "ready" | "unavailable";

export default function HomeOnlineStat({ href }: { href: string }) {
  const [state, setState] = useState<StatState>("loading");
  const [online, setOnline] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void loadHomeSnapshot().then((snapshot) => {
      if (!alive) return;
      if (!snapshot || !snapshot.presenceAvailable || snapshot.counts.online === null) {
        setState("unavailable");
        return;
      }
      setOnline(snapshot.counts.online);
      setState("ready");
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Link href={href} className="ds-stat ds-stat-link">
      <div className="ds-mono">Online now</div>
      <div className="ds-stat-value">
        {state === "ready" && online !== null ? online.toLocaleString("en-US") : state === "loading" ? "…" : "—"}
      </div>
      <div className="ds-stat-delta">
        {state === "ready" ? "Tap to see who's online" : state === "unavailable" ? "Presence unavailable" : "From the bot's live roster"}
      </div>
    </Link>
  );
}
