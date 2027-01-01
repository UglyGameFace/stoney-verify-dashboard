import type { ReactNode } from "react";
import Link from "next/link";
import AppShell from "@/components/shell/AppShell";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import type { StaffPageResolution } from "@/lib/pageGuard";

// Revamp shell: staff pages render inside the new AppShell (dual desktop /
// mobile presentations from one nav model). Slice 10 removed the last
// legacy exports (LegacyStaffShell, PageHeader) — zero importers remained.
export function StaffShell({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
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


