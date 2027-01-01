import Link from "next/link";
import { redirect } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import { getDashboardAuthSession, type DashboardAuthSession } from "@/lib/dashboard-auth";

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

function DashboardLockedHome() {
  return (
    <div style={{ maxWidth: 720 }} aria-label="Dashboard locked until server selection">
      <div className="ds-page-head">
        <div className="ds-mono">Dashboard</div>
        <h1>Choose a server before the dashboard loads</h1>
        <p>
          You are signed in, but no server is selected yet. Pick the Discord server Dank Shield should
          manage before opening the staff dashboard or member portal.
        </p>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Link href="/servers" className="ds-btn primary">Choose Server</Link>
        <Link href="/auth-status" className="ds-btn">View Account</Link>
      </div>
    </div>
  );
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function HomePage() {
  const session = await safeDashboardAuthSession();
  if (!session) return <AuthStatePage variant="login" showReset={true} showBack={false} />;

  const guildId = clean(session.selectedGuildId);
  if (!guildId) {
    return (
      <AppShell>
        <DashboardLockedHome />
      </AppShell>
    );
  }

  redirect(dashboardBaseHref(guildId));
}
