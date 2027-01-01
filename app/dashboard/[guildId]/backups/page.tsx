import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import PlannedPage from "@/components/shell/PlannedPage";
import { ArchiveIcon, ChartIcon, ShieldIcon, UsersIcon } from "@/components/shell/icons";
import { resolveStaffPage } from "@/lib/pageGuard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function BackupsPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;

  return (
    <StaffShell>
      <PlannedPage
        eyebrow="System"
        title="Backups"
        intro="Server snapshots and recovery — what was saved, when it runs, and a plan-first restore that shows exactly what will change before anything is touched."
        items={[
          {
            icon: ArchiveIcon,
            title: "Snapshots",
            copy: "Every saved backup with its date, size, and what it covers — channels, roles, and settings.",
          },
          {
            icon: ChartIcon,
            title: "Schedule",
            copy: "Nightly automatic backups and the retention window, visible at a glance.",
          },
          {
            icon: ShieldIcon,
            title: "Plan-first restore",
            copy: "A restore shows the full plan — what comes back, what is overwritten — before it runs.",
          },
          {
            icon: UsersIcon,
            title: "Recovery roster",
            copy: "Quarantined and removed members a restore can bring back, with their saved roles.",
          },
        ]}
        todayNote={
          <>
            <strong>Today:</strong> backups are managed from the bot in Discord — run <strong>/dank</strong>{" "}
            and open Backups there. Snapshots keep running on their schedule; only the dashboard page is
            still being built.
          </>
        }
      />
    </StaffShell>
  );
}
