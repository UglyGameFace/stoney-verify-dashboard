import Link from "next/link";
import { getServerOverview } from "@/lib/serverState";

// One-glance server overview at the top of the per-server home: setup state,
// protection state, the headline counters, and Pro coverage — every value
// read from the bot's own storage (see lib/serverState.ts).

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ minWidth: 150, flex: "1 1 150px", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 14, padding: "10px 12px", background: "rgba(255,255,255,0.04)" }}>
      <div className="muted" style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}>{label}</div>
      <div style={{ marginTop: 4, fontWeight: 800 }}>{value}</div>
    </div>
  );
}

export default async function ServerOverviewCard({ guildId }: { guildId: string }) {
  let overview: Awaited<ReturnType<typeof getServerOverview>> | null = null;
  try {
    overview = await getServerOverview(guildId);
  } catch {
    overview = null;
  }
  const base = `/dashboard/${encodeURIComponent(guildId)}`;
  if (!overview) {
    return (
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="muted" style={{ marginBottom: 6 }}>Server Overview</div>
        <p className="muted" style={{ margin: 0 }}>Live server state could not be loaded just now — the panels below still work.</p>
      </div>
    );
  }

  const { setup, antiNuke, spamGuard, stats, pro } = overview;
  const setupLabel = !setup.hasConfigRow
    ? "Not set up yet"
    : setup.setupCompleted
      ? "Setup complete"
      : "Setup in progress";

  return (
    <section className="card" style={{ marginBottom: 18 }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div className="muted" style={{ marginBottom: 6 }}>Server Overview</div>
          <h2 style={{ margin: 0 }}>This server at a glance</h2>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <Link href={`${base}/protection`} className="button ghost" style={{ width: "auto" }}>Protection</Link>
          <Link href={`${base}/stats`} className="button ghost" style={{ width: "auto" }}>Stats</Link>
          <Link href={`${base}/verification`} className="button ghost" style={{ width: "auto" }}>Verification</Link>
          <Link href={`${base}/pro`} className="button ghost" style={{ width: "auto" }}>Pro</Link>
          <Link href={`${base}/features`} className="button ghost" style={{ width: "auto" }}>Features</Link>
        </div>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 14 }}>
        <Chip label="Setup" value={setupLabel} />
        <Chip label="Anti-nuke" value={antiNuke.enabled ? `On · ${antiNuke.mode === "alert" ? "Alert only" : "Contain"}` : "Off"} />
        <Chip label="SpamGuard" value={spamGuard.enabled ? `On · ${spamGuard.mode.replace("_", " ")}` : "Off"} />
        <Chip label="Open tickets" value={stats.tickets.known ? String(stats.tickets.open) : "—"} />
        <Chip label="Spam blocked" value={String(stats.spamBlocked)} />
        <Chip label="Pro coverage" value={!pro.available ? "Couldn't check" : pro.linked ? "Covered" : "Not covered"} />
      </div>
    </section>
  );
}
