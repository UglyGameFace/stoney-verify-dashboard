import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import BackupsClient from "@/components/dashboard/BackupsClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Backups (revamp Slice 6). Snapshots live in the bot's own Postgres
// and the schedule in its guild config, so the whole page runs
// through the bot-command queue from the client: snapshot list,
// schedule, create-now, pin, delete, and the plan-first restore.

export default async function BackupsPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  return (
    <StaffShell>
      <BackupsClient />
    </StaffShell>
  );
}
