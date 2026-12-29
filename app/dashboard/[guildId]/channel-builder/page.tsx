import type { ReactNode } from "react";
import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import { getDashboardAuthSession, type DashboardAuthSession } from "@/lib/dashboard-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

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

function StaffShell({ children }: { children: ReactNode }) {
  return (
    <>
      <Sidebar />
      <main className="content">{children}</main>
    </>
  );
}

function GuildMismatchState({ routeGuildId, selectedGuildId }: { routeGuildId: string; selectedGuildId: string }) {
  return (
    <main className="auth-state-page">
      <div className="card auth-state-card">
        <div className="muted auth-state-eyebrow">Server Context Required</div>
        <h1>Open this page from the selected server</h1>
        <p className="muted">
          This URL is for server {routeGuildId}, but your active selected server is {selectedGuildId || "not set"}.
        </p>
        <div className="auth-state-actions">
          <Link href="/servers" className="button primary">Choose Server</Link>
          <Link href="/auth-status" className="button ghost">View Account</Link>
        </div>
      </div>
    </main>
  );
}

export default async function ChannelBuilderPage({ params }: PageProps) {
  const routeGuildId = clean(params.guildId);
  const session = await safeDashboardAuthSession();
  if (!session) return <AuthStatePage variant="login" showReset={true} showBack={false} />;

  const selectedGuildId = clean(session.selectedGuildId);
  if (!routeGuildId || selectedGuildId !== routeGuildId) {
    return <GuildMismatchState routeGuildId={routeGuildId || "unknown"} selectedGuildId={selectedGuildId} />;
  }

  if (!session.isStaff) {
    return <AuthStatePage variant="forbidden" showReset={true} showBack={true} />;
  }

  return (
    <StaffShell>
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="muted" style={{ marginBottom: 8 }}>Channel Builder</div>
        <h1 style={{ marginTop: 0 }}>Not available on the dashboard</h1>
        <p className="muted" style={{ lineHeight: 1.6 }}>
          The old web Channel Builder sent jobs to the bot over a direct connection that no longer exists,
          so it has been removed instead of pretending to work. Channel names, fonts, and server design are
          handled inside Discord, where the bot can apply them directly:
        </p>
        <p style={{ lineHeight: 1.6 }}>
          In Discord, run <strong>/dank setup</strong> and open <strong>More Options → Channel Name Fonts</strong>,
          or open the <strong>Design</strong> section of the bot&apos;s home panel.
        </p>
        <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 14 }}>
          <Link href={dashboardBaseHref(routeGuildId)} className="button primary" style={{ width: "auto" }}>Back to Overview</Link>
          <Link href={`${dashboardBaseHref(routeGuildId)}/features`} className="button ghost" style={{ width: "auto" }}>Server Features</Link>
        </div>
      </div>
    </StaffShell>
  );
}
