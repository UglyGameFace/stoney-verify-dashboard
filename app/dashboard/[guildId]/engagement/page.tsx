import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import EngagementClient from "@/components/dashboard/EngagementClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Engagement (revamp Slices 4–5) — was a planned-state page naming
// five systems the bot runs with no dashboard surface. Leveling
// landed in Slice 4 (settings + leaderboard through the bot, every
// save verified by read-back); Starboard and Giveaways land in
// Slice 5 (starboard settings + stats, giveaway list / end-early /
// reroll / create — all through the bot-command queue). Social
// alerts and economy stay as honest planned tabs inside the page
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
