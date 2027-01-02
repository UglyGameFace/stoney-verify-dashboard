import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import ProtectionClient from "@/components/dashboard/ProtectionClient";
import { getServerOverview } from "@/lib/serverState";
import { getProtectionLiveState } from "@/lib/protectionLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function ProtectionPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const overview = await getServerOverview(guildId);
  const live = await getProtectionLiveState(guildId, overview.config);
  return (
    <AppShell guildId={guildId}>
      <ProtectionClient
        guildId={guildId}
        initialAntiNuke={overview.antiNuke}
        initialSpamGuard={overview.spamGuard}
        initialLive={live}
        canManage={resolution.session.isServerManager}
      />
    </AppShell>
  );
}
