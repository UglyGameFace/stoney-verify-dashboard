"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadHomeSnapshot } from "./homeSnapshot";

// Home "Members" stat. The server total comes from the SAME source as
// the Members tab — the bot's members_snapshot command, via
// /api/dashboard/members — loaded client-side so Home's server render
// never waits on the bot. It deliberately does NOT read the Supabase
// guild_members mirror: that table only holds members the bot has
// synced, so its row count drifts from the real server total (the bug
// this component replaces). When the bot doesn't answer, the stat
// shows "—" instead of falling back to the mirror count. The fetch is
// shared with HomeOnlineStat (see homeSnapshot.ts) so Home queues one
// snapshot command, not two.

type StatState = "loading" | "ready" | "unavailable";

export default function HomeMembersStat({ href, delta }: { href: string; delta: string }) {
  const [state, setState] = useState<StatState>("loading");
  const [memberCount, setMemberCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void loadHomeSnapshot().then((snapshot) => {
      if (!alive) return;
      if (!snapshot) {
        setState("unavailable");
        return;
      }
      setMemberCount(snapshot.memberCount);
      setState("ready");
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Link href={href} className="ds-stat ds-stat-link">
      <div className="ds-mono">Members</div>
      <div className="ds-stat-value">
        {state === "ready" && memberCount !== null ? memberCount.toLocaleString("en-US") : state === "loading" ? "…" : "—"}
      </div>
      <div className="ds-stat-delta">
        {state === "unavailable" ? "Member count isn't available right now" : delta}
      </div>
    </Link>
  );
}
