import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import EngagementClient from "@/components/dashboard/EngagementClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Engagement (revamp Slice 4) — was a planned-state page naming five
// systems the bot runs with no dashboard surface. Leveling now lands
// for real: settings + leaderboard read and written through the bot
// (leveling_snapshot / leveling_update_settings commands), every save
// verified by the bot's read-back. Social alerts, starboard,
// giveaways, and economy stay as honest planned tabs inside the page
// until their slices land.
export default async function EngagementPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  return (
    <AppShell guildId={guildId}>
      <EngagementClient guildId={guildId} />
    </AppShell>
  );
}
