import { cookies } from "next/headers";
import ServerSelector from "@/components/dashboard/ServerSelector";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import AppShell from "@/components/shell/AppShell";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const ACCESS_COOKIE = "discord_access_token";
const REFRESH_COOKIE = "discord_refresh_token";
const SERVER_CACHE_COOKIE = "dank_manageable_servers_cache";

function hasDashboardEntryProof(): boolean {
  const store = cookies();
  return Boolean(
    store.get(ACCESS_COOKIE)?.value ||
    store.get(REFRESH_COOKIE)?.value ||
    store.get(SERVER_CACHE_COOKIE)?.value
  );
}

// Slice 10 — /servers renders in the revamp shell like everything else.
// The old "Step 1 of 3" setup-workspace framing is gone: picking a server
// is not step one of a ticket-setup flow, it is the Servers destination
// from the mockup's page map. The picker itself (ServerSelector, fed by
// /api/servers) is unchanged — the landing page's picker is the primary
// path; this route stays for switching and for direct links.
export default async function ServersPage() {
  const signedInOrRecentlyVerified = hasDashboardEntryProof();

  if (!signedInOrRecentlyVerified) {
    return (
      <AuthStatePage
        variant="login"
        message="Sign in with Discord to choose which server you want to manage. After login, you will come right back here instead of seeing an empty server list."
        showReset={true}
        showBack={false}
        returnTo="/servers"
      />
    );
  }

  return (
    <AppShell>
      <div className="ds-page-head">
        <div className="ds-mono">Servers</div>
        <h1>Choose your server</h1>
        <p>Pick the Discord server Dank Shield should manage. Servers without the bot offer an invite instead.</p>
      </div>
      <ServerSelector />
    </AppShell>
  );
}
