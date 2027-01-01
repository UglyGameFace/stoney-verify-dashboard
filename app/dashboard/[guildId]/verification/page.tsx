import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import { readGuildConfig } from "@/lib/guildConfig";
import { verificationState } from "@/lib/serverState";
import VerificationClient from "@/components/dashboard/VerificationClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Verification (revamp Slice 6). The counts, ID results, and staff
// decisions are this page's long-standing server-side reads
// (verificationState — member_events, pass/fail + provider + date
// only) and keep working unchanged; the client adds the layer the
// audit found missing — the actual configuration and the pending
// staff-review queue — through the bot-command queue.

export default async function VerificationPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const { config } = await readGuildConfig(guildId);
  const state = await verificationState(guildId, config);

  return (
    <StaffShell>
      <VerificationClient
        guildId={guildId}
        data={{
          members: state.members,
          idResults: state.idResults,
          recentDecisions: state.recentDecisions,
        }}
      />
    </StaffShell>
  );
}
