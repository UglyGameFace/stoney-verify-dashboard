import Link from "next/link";
import TicketFormsManager from "@/components/dashboard/TicketFormsManager";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import { StaffShell } from "@/components/dashboard/GuildPageShell";
import { getDashboardAuthSession, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { refreshPageSessionIfNeeded } from "@/lib/page-session-refresh";

type PageProps = {
  params: { guildId: string };
};

function clean(value: unknown): string {
  return String(value || "").trim();
}

function dashboardBaseHref(guildId: string): string {
  return `/dashboard/${encodeURIComponent(guildId)}`;
}

async function safeDashboardAuthSession(): Promise<DashboardAuthSession | null> {
  try {
    return await getDashboardAuthSession();
  } catch {
    return null;
  }
}

function GuildMismatchState({ routeGuildId, selectedGuildId }: { routeGuildId: string; selectedGuildId: string }) {
  return (
    <main className="auth-state-page">
      <div className="card auth-state-card">
        <div className="muted auth-state-eyebrow">Server Context Required</div>
        <h1>Open forms from the selected server</h1>
        <p className="muted">
          This forms URL is for server {routeGuildId}, but your active selected server is {selectedGuildId || "not set"}. Pick the server from Servers first so access is verified cleanly.
        </p>
        <div className="auth-state-actions">
          <Link href="/servers" className="button primary">Choose Server</Link>
          <Link href="/auth-status" className="button ghost">View Account</Link>
        </div>
      </div>
    </main>
  );
}

function StaffRequiredState({ guildId }: { guildId: string }) {
  return (
    <main className="auth-state-page">
      <div className="card auth-state-card">
        <div className="muted auth-state-eyebrow">Staff Access Required</div>
        <h1>Ticket forms are staff-only</h1>
        <p className="muted">
          You are signed in, but this selected server did not confirm staff or Manage Server access for this page.
        </p>
        <div className="auth-state-actions">
          <Link href="/servers" className="button primary">Choose Server</Link>
          <Link href="/auth-status" className="button ghost">View Account</Link>
          <Link href={dashboardBaseHref(guildId)} className="button ghost">Dashboard</Link>
        </div>
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GuildFormsPage({ params }: PageProps) {
  const routeGuildId = clean(params.guildId);
  refreshPageSessionIfNeeded(routeGuildId ? `${dashboardBaseHref(routeGuildId)}/forms` : "/servers");

  const session = await safeDashboardAuthSession();
  if (!session) {
    return (
      <AuthStatePage
        variant="login"
        message="The dashboard could not validate your Discord session for ticket forms. Sign in again and you will return to this forms page."
        showReset={true}
        showBack={false}
        returnTo={routeGuildId ? `${dashboardBaseHref(routeGuildId)}/forms` : "/servers"}
      />
    );
  }

  const selectedGuildId = clean(session.selectedGuildId);
  if (!routeGuildId || selectedGuildId !== routeGuildId) return <GuildMismatchState routeGuildId={routeGuildId || "unknown"} selectedGuildId={selectedGuildId} />;
  if (!session.isStaff) return <StaffRequiredState guildId={routeGuildId} />;

  const base = dashboardBaseHref(routeGuildId);

  return (
    <StaffShell>
      <div className="ds-tix-head">
        <div className="ds-tix-head-main">
          <div className="ds-mono">Community · Tickets</div>
          <h1>Ticket Forms</h1>
          <p className="ds-tix-sub">
            Control what members answer after choosing an issue type. Smart defaults work automatically, and
            custom questions override them per category.
          </p>
        </div>
        <div className="ds-tix-head-actions">
          <Link href={`${base}/tickets`} className="ds-btn">
            Queue
          </Link>
          <Link href={`${base}/categories`} className="ds-btn">
            Categories
          </Link>
        </div>
      </div>
      <TicketFormsManager />
    </StaffShell>
  );
}
