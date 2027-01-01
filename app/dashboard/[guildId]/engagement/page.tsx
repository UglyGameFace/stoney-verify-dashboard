import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import PlannedPage from "@/components/shell/PlannedPage";
import { ChartIcon, SparklesIcon, TicketIcon, UsersIcon } from "@/components/shell/icons";
import { resolveStaffPage } from "@/lib/pageGuard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function EngagementPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;

  return (
    <StaffShell>
      <PlannedPage
        eyebrow="Community"
        title="Engagement"
        intro="Leveling, social alerts, starboard, giveaways, and the server economy — the community systems the bot already runs, gathered onto one dashboard page."
        items={[
          {
            icon: SparklesIcon,
            title: "Leveling & XP",
            copy: "Message and voice XP rates, level roles, the leaderboard, and per-channel multipliers.",
          },
          {
            icon: ChartIcon,
            title: "Social alerts",
            copy: "RSS, YouTube, Twitch, and Bluesky feeds posting into your announcement channels.",
          },
          {
            icon: UsersIcon,
            title: "Starboard & giveaways",
            copy: "Starboard thresholds and channel, plus giveaway hosting, entries, and rerolls.",
          },
          {
            icon: TicketIcon,
            title: "Economy",
            copy: "Currency settings and balances for the server's economy features.",
          },
        ]}
        todayNote={
          <>
            <strong>Today:</strong> all of this is managed from the bot in Discord — run <strong>/dank</strong>{" "}
            and open the Engagement sections there. Nothing here is switched off; the dashboard page is
            what&apos;s still being built.
          </>
        }
      />
    </StaffShell>
  );
}
