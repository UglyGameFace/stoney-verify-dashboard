import Link from "next/link";
import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate, PageHeader } from "@/components/dashboard/GuildPageShell";
import { getServerOverview } from "@/lib/serverState";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

function StatBlock({ label, value, helper }: { label: string; value: string; helper?: string }) {
  return (
    <div className="card" style={{ minWidth: 170, flex: "1 1 170px" }}>
      <div className="muted" style={{ marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 1 }}>{value}</div>
      {helper ? <div className="muted" style={{ marginTop: 8 }}>{helper}</div> : null}
    </div>
  );
}

export default async function StatsPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const overview = await getServerOverview(guildId);
  const stats = overview.stats;
  const base = `/dashboard/${encodeURIComponent(guildId)}`;

  return (
    <StaffShell>
      <PageHeader
        eyebrow="Server Stats"
        title="Server stats"
        copy="The same counters the bot paints into the Server Stats channels in Discord — read from the bot's own stored counts, so the two never tell different stories."
      />
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <strong>Stats display in Discord:</strong> {stats.displayEnabled ? "On" : "Off"}
            <div className="muted" style={{ marginTop: 4 }}>
              {stats.displayEnabled
                ? "The counter channels are live in this server."
                : "Turn it on from the bot in Discord: /dank home → Stats → Enable Stats."}
            </div>
          </div>
          <Link href={`${base}/protection`} className="button ghost" style={{ width: "auto" }}>Protection settings</Link>
        </div>
      </div>
      <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
        <StatBlock label="Spam blocked" value={String(stats.spamBlocked)} />
        <StatBlock label="Invites blocked" value={String(stats.invitesBlocked)} />
        <StatBlock label="Timeouts issued" value={String(stats.timeoutsIssued)} />
        <StatBlock label="Quarantines" value={String(stats.quarantines)} />
        <StatBlock label="Open tickets" value={stats.tickets.known ? String(stats.tickets.open) : "—"} helper={stats.tickets.known ? `${stats.tickets.claimed} claimed` : "Ticket table unavailable"} />
        <StatBlock label="Closed tickets" value={stats.tickets.known ? String(stats.tickets.closed) : "—"} />
      </div>
    </StaffShell>
  );
}
