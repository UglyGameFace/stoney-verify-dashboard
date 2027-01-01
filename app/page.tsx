import { redirect } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import LandingServerPicker from "@/components/dashboard/LandingServerPicker";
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

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function HomePage() {
  const session = await safeDashboardAuthSession();
  if (!session) return <AuthStatePage variant="login" showReset={true} showBack={false} />;

  const guildId = clean(session.selectedGuildId);
  if (!guildId) {
    return (
      <AppShell>
        <LandingServerPicker />
      </AppShell>
    );
  }

  redirect(dashboardBaseHref(guildId));
}
