import Link from "next/link";
import { headers } from "next/headers";
import DashboardClient from "@/components/DashboardClient";
import { LegacyStaffShell, StaffPageGate } from "@/components/dashboard/GuildPageShell";
import { resolveStaffPage } from "@/lib/pageGuard";
import type { DashboardAuthSession } from "@/lib/dashboard-auth";
import { env } from "@/lib/env";

// Transitional route (Slice 1 of the revamp): the ticket queue + members
// workspace used to live on the guild Home page. Home is now the mockup
// overview, so the full DashboardClient workspace keeps its own route here,
// still on the legacy shell — DashboardClient ships its own bottom
// navigation, which would fight the new shell's mobile tab bar. It moves
// into the new shell when the Tickets page itself is rebuilt in a later
// slice. Deep links: #tickets (queue) and #members (member list).

type DashboardPayload = Record<string, unknown>;

type PageProps = {
  params: { guildId: string };
};

function clean(value: unknown): string {
  return String(value || "").trim();
}

function dashboardBaseHref(guildId: string): string {
  return `/dashboard/${encodeURIComponent(guildId)}`;
}

function resolveAppOrigin(): string {
  const explicitCandidates = [
    env?.siteUrl,
    env?.appUrl,
    env?.baseUrl,
    env?.publicUrl,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.SITE_URL,
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
  ]
    .map(clean)
    .filter(Boolean);

  if (explicitCandidates.length) return explicitCandidates[0].replace(/\/+$/, "");

  const headerStore = headers();
  const host = clean(headerStore.get("x-forwarded-host")) || clean(headerStore.get("host"));
  const proto = clean(headerStore.get("x-forwarded-proto")) || (host.includes("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return host ? `${proto}://${host}` : "http://127.0.0.1:3000";
}

async function fetchDashboardJson(pathname: string, fallbackData: DashboardPayload): Promise<DashboardPayload> {
  try {
    const headerStore = headers();
    const origin = resolveAppOrigin();
    const cookieHeader = clean(headerStore.get("cookie"));
    const authHeader = clean(headerStore.get("authorization"));

    const response = await fetch(`${origin}${pathname}`, {
      method: "GET",
      cache: "no-store",
      headers: {
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...(authHeader ? { authorization: authHeader } : {}),
        accept: "application/json",
        "x-dashboard-internal": "1",
      },
    });

    if (!response.ok) return fallbackData;
    const json = (await response.json().catch(() => null)) as DashboardPayload | null;
    return json && typeof json === "object" ? json : fallbackData;
  } catch {
    return fallbackData;
  }
}

function buildFallbackStaffData(session: DashboardAuthSession, guildId: string): DashboardPayload {
  return {
    ok: true,
    selectedGuildId: guildId || session.selectedGuildId || null,
    staffUserId: session.user.discord_id,
    viewer: {
      id: session.user.discord_id,
      discord_id: session.user.discord_id,
      username: session.user.username,
      display_name: session.member.display_name,
      avatar_url: session.user.avatar_url,
      isStaff: true,
      isServerManager: session.isServerManager,
      access_label: session.member.access_label,
      role_names: session.member.roles,
    },
    generated_at: new Date().toISOString(),
    tickets: [],
    activeTickets: [],
    events: [],
    warns: [],
    raids: [],
    fraud: [],
    fraudFlagsList: [],
    roles: [],
    metrics: [],
    categories: [],
    recentJoins: [],
    recentActiveMembers: [],
    recentFormerMembers: [],
    guildMembers: [],
    members: [],
    memberRows: [],
    memberCounts: { tracked: 0, active: 0, former: 0, pendingVerification: 0, verified: 0, staff: 0 },
    counts: { openTickets: 0, warnsToday: 0, raidAlerts: 0, fraudFlags: 0 },
  };
}

function StaffQuickToolsCard({ guildId }: { guildId: string }) {
  const base = dashboardBaseHref(guildId);
  return (
    <div className="card staff-quick-tools-card" style={{ marginBottom: 18 }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 14, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="muted" style={{ marginBottom: 8 }}>Staff Tools</div>
          <h2 style={{ margin: 0 }}>Tickets &amp; members</h2>
          <p className="muted" style={{ marginTop: 8, maxWidth: 720 }}>
            The full ticket queue and member workspace for this server. It keeps its current layout in
            this slice of the revamp and moves into the new shell when the Tickets page is rebuilt.
          </p>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <Link href="/servers" className="button ghost" style={{ width: "auto" }}>Change Server</Link>
          <Link href={`${base}/categories`} className="button ghost" style={{ width: "auto" }}>Categories</Link>
          <Link href={`${base}/forms`} className="button ghost" style={{ width: "auto" }}>Forms</Link>
        </div>
      </div>
    </div>
  );
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GuildTicketsPage({ params }: PageProps) {
  const guildId = clean(params.guildId);
  const resolution = await resolveStaffPage(guildId);
  if (resolution.kind !== "ok") return <StaffPageGate resolution={resolution} routeGuildId={guildId} />;

  const { session } = resolution;
  const staffData = await fetchDashboardJson("/api/staff/dashboard", buildFallbackStaffData(session, guildId));

  return (
    <LegacyStaffShell>
      <StaffQuickToolsCard guildId={guildId} />
      <DashboardClient
        initialData={staffData}
        staffName={session.user.username || session.discordUser.username || env?.defaultStaffName || "Staff"}
        initialStaffId={session.user.discord_id}
      />
    </LegacyStaffShell>
  );
}
