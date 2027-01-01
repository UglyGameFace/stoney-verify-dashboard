import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import DesignContentClient from "@/components/dashboard/DesignContentClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Design & Content (revamp Slice 9) — was a PlannedPage naming four
// systems the bot runs with no dashboard surface. Now real: welcome
// flow, reaction roles, custom commands + autoresponders, temp
// voice, ticket transcripts, welcome/goodbye card style (all stored
// in the canonical guild config and saved through the bot's own
// patch RPC with read-back verification), the Embed Studio library
// inventory (editing stays in the Discord Studio — a visual editor
// this page doesn't pretend to replace), and Soundboard clip
// metadata (Discord-native sounds; see the soundboard route for why
// there is no player or trimmer here).
export default async function DesignPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  return (
    <AppShell guildId={guildId}>
      <DesignContentClient guildId={guildId} />
    </AppShell>
  );
}
