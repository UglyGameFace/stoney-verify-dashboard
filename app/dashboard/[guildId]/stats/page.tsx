import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import AnalyticsClient from "@/components/dashboard/AnalyticsClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Analytics (revamp Slice 3) — this route used to be "Server Stats":
// six protection/ticket counters wearing a stats costume. It now
// renders the bot's real analytics (windows, heatmap, voice minutes,
// CSV) through the analytics_snapshot bot command. The counters the
// old page showed live where they belong: open tickets on Home, the
// protection counts on Protection.
export default async function AnalyticsPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  return (
    <AppShell guildId={guildId}>
      <AnalyticsClient guildId={guildId} />
    </AppShell>
  );
}
