import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import MembersClient from "@/components/dashboard/MembersClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Members (revamp Slice 7) — the standalone member page the audit
// asked for. Member information used to be scattered: Home
// deep-linked into the transitional tickets workspace's #members
// tab, verification reads lived on the Verification page, quarantine
// on Protection, XP on Engagement. This page re-homes all of it over
// the bot-command queue (members_snapshot / member_detail): the
// roster is the bot's cached member list enriched with bulk XP,
// quarantine state and warning counts; the detail pane assembles
// verification, leveling, quarantine, warnings and history from the
// earlier slices' own stores. The one write — quarantine restore —
// reuses Slice 2's quarantine_restore command and is verified by
// read-back before the page calls it done.
export default async function MembersPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  return (
    <AppShell guildId={guildId}>
      <MembersClient guildId={guildId} />
    </AppShell>
  );
}
