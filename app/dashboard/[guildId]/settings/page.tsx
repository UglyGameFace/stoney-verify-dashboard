import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import PlannedPage from "@/components/shell/PlannedPage";
import { ArchiveIcon, GearIcon, ShieldIcon, SparklesIcon } from "@/components/shell/icons";
import { resolveStaffPage } from "@/lib/pageGuard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function SettingsPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  const base = `/dashboard/${encodeURIComponent(guildId)}`;

  return (
    <StaffShell>
      <PlannedPage
        eyebrow="System"
        title="Server Settings"
        intro="The server's core configuration — profile, staff roles, log channels, and feature switches — in one settings page instead of spread across bot panels."
        items={[
          {
            icon: GearIcon,
            title: "Server profile",
            copy: "Server name, staff role, log channel, and timezone used across the dashboard.",
          },
          {
            icon: SparklesIcon,
            title: "Feature switches",
            copy: "Which Dank Shield systems are on for this server. The current switches already work — use the Features page below until this page lands.",
          },
          {
            icon: ShieldIcon,
            title: "Pro coverage",
            copy: "What the server's plan covers. The current coverage page is linked below and stays accurate until this page replaces it.",
          },
          {
            icon: ArchiveIcon,
            title: "Danger zone",
            copy: "Reset and removal actions, each behind its own confirmation — never bundled with anything else.",
          },
        ]}
        todayNote={
          <>
            <strong>Today:</strong> most settings still live in the bot&apos;s panels in Discord (
            <strong>/dank</strong>), and the two dashboard pages below already work — they stay reachable
            from here until this page replaces them.
          </>
        }
        links={[
          { label: "Feature switches (current page)", href: `${base}/features` },
          { label: "Pro coverage (current page)", href: `${base}/pro` },
          { label: "Your account", href: "/auth-status" },
        ]}
      />
    </StaffShell>
  );
}
