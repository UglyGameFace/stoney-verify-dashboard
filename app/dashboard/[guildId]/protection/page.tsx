import { resolveStaffPage } from "@/lib/pageGuard";
import { StaffPageGate } from "@/components/dashboard/GuildPageShell";
import AppShell from "@/components/shell/AppShell";
import ProtectionClient from "@/components/dashboard/ProtectionClient";
import { getServerOverview } from "@/lib/serverState";
import { readGuildConfig } from "@/lib/guildConfig";
import { getProtectionLiveState } from "@/lib/protectionLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: { guildId: string } };

export default async function ProtectionPage({ params }: PageProps) {
  const guildId = String(params.guildId || "").trim();
  const resolution = await resolveStaffPage(guildId);
  const gate = <StaffPageGate resolution={resolution} routeGuildId={guildId} />;
  if (resolution.kind !== "ok") return gate;

  const [overview, { config }] = await Promise.all([getServerOverview(guildId), readGuildConfig(guildId)]);
  const live = await getProtectionLiveState(guildId, config);
  return (
    <AppShell guildId={guildId}>
      <ProtectionClient
        guildId={guildId}
        initialAntiNuke={overview.antiNuke}
        initialSpamGuard={overview.spamGuard}
        initialLive={live}
      />
    </AppShell>
  );
}
