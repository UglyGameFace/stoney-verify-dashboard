import type { ReactNode } from "react";
import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import AppShell from "@/components/shell/AppShell";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import type { StaffPageResolution } from "@/lib/pageGuard";

// Revamp shell: staff pages render inside the new AppShell (dual desktop /
// mobile presentations from one nav model). Page content keeps its legacy
// classes this slice; pages are rebuilt one by one in later slices.
export function StaffShell({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}

// The pre-revamp shell, kept for pages that cannot sit inside the new shell
// yet (this slice: the transitional tickets route re-homing DashboardClient,
// whose own bottom navigation conflicts with the new mobile tab bar).
export function LegacyStaffShell({ children }: { children: ReactNode }) {
  return (
    <>
      <Sidebar />
      <main className="content">{children}</main>
    </>
  );
}

export function GuildMismatchState({ routeGuildId, selectedGuildId }: { routeGuildId: string; selectedGuildId: string }) {
  return (
    <main className="auth-state-page">
      <div className="card auth-state-card">
        <div className="muted auth-state-eyebrow">Server Context Required</div>
        <h1>Open this server from the picker</h1>
        <p className="muted">
          This URL is for server {routeGuildId}, but your active selected server is {selectedGuildId || "not set"}. Pick the server from Servers first so access is verified cleanly.
        </p>
        <div className="auth-state-actions">
          <Link href="/servers" className="button primary">Choose Server</Link>
          <Link href="/auth-status" className="button ghost">View Account</Link>
        </div>
      </div>
    </main>
  );
}

// Renders the blocking states for a resolved staff page; returns null when
// the page may render its content.
export function StaffPageGate({ resolution, routeGuildId }: { resolution: StaffPageResolution; routeGuildId: string }) {
  if (resolution.kind === "ok") return null;
  if (resolution.kind === "login") return <AuthStatePage variant="login" showReset={true} showBack={false} />;
  if (resolution.kind === "forbidden") return <AuthStatePage variant="forbidden" showReset={true} showBack={true} />;
  return <GuildMismatchState routeGuildId={routeGuildId || "unknown"} selectedGuildId={resolution.selectedGuildId} />;
}

export function PageHeader({ eyebrow, title, copy }: { eyebrow: string; title: string; copy?: string }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div className="muted" style={{ marginBottom: 6 }}>{eyebrow}</div>
      <h1 style={{ margin: 0 }}>{title}</h1>
      {copy ? <p className="muted" style={{ marginTop: 8, maxWidth: 760, lineHeight: 1.55 }}>{copy}</p> : null}
    </div>
  );
}
