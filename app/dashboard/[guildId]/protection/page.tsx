import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffShell, StaffPageGate, PageHeader } from "@/components/dashboard/GuildPageShell";
import ProtectionSettingsClient from "@/components/dashboard/ProtectionSettingsClient";
import { getServerOverview } from "@/lib/serverState";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function ProtectionPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const overview = await getServerOverview(guildId);
  return (
    <StaffShell>
      <PageHeader
        eyebrow="Protection"
        title="Protection settings"
        copy="Anti-nuke and SpamGuard for this server. What you save here is written into the same settings the bot reads — give it a few seconds and Discord and this page agree."
      />
      <ProtectionSettingsClient initialAntiNuke={overview.antiNuke} initialSpamGuard={overview.spamGuard} />
    </StaffShell>
  );
}
