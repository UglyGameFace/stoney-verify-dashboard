import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import TicketsWorkspace from "@/components/tickets/TicketsWorkspace";
import { resolveStaffPage } from "@/lib/pageGuard";

// Slice 8 — the Tickets workspace lives in the revamp shell now. The
// transitional route that re-homed the legacy DashboardClient (with its
// own bottom navigation fighting the shell's tab bar) is gone; the queue
// and the open ticket are one workspace here, and every operation runs
// through the same /api/tickets routes the legacy workspace used.
// Deep link: ?t=<ticket id> opens that ticket in the workspace.

type PageProps = {
  params: { guildId: string };
};

function clean(value: unknown): string {
  return String(value || "").trim();
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GuildTicketsPage({ params }: PageProps) {
  const guildId = clean(params.guildId);
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;

  const { session } = resolution;

  return (
    <StaffShell>
      <TicketsWorkspace guildId={guildId} initialStaffId={clean(session.user.discord_id)} />
    </StaffShell>
  );
}
