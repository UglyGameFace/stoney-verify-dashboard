import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import EmbedStudioClient from "@/components/dashboard/EmbedStudioClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

// Embed Studio editor. The Design & Content page used to show this
// library as a read-only inventory ("building and editing embeds
// stays in Discord"); the owner asked for the full editor instead.
// Everything here runs over the bot-command queue: the bot validates
// projects through embed_studio_core, writes through the Studio's
// own storage path (the v2 store is the live backend), and verifies
// every write on re-read before the page calls it saved. Publishing
// covers plain projects (text, embeds, link buttons) — role-button
// and form projects keep publishing from the Discord Studio, where
// their live controls are wired; the editor loads and saves them
// without dropping those controls and says so on the page.
export default async function EmbedStudioPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  return (
    <AppShell guildId={guildId}>
      <EmbedStudioClient guildId={guildId} />
    </AppShell>
  );
}
