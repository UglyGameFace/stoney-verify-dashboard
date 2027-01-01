import type { ReactNode } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import AppShell from "@/components/shell/AppShell";
import HomeView, { type HomeData, type HomeNeed, type HomeProtectionRow } from "@/components/home/HomeView";
import UserDashboardClient from "@/components/UserDashboardClient";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import { getDashboardAuthSession, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { getServerOverview, memberCounts, type ServerOverview } from "@/lib/serverState";
import { raidFromConfig, securityDepthFromConfig } from "@/lib/protectionLive";
import { env } from "@/lib/env";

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

async function safeDashboardAuthSession(): Promise<DashboardAuthSession | null> {
  try {
    return await getDashboardAuthSession();
  } catch {
    return null;
  }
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

function buildFallbackUserData(session: DashboardAuthSession, guildId: string): DashboardPayload {
  return {
    ok: true,
    selectedGuildId: guildId || session.selectedGuildId || null,
    viewer: {
      discord_id: session.user.discord_id,
      username: session.user.username,
      display_name: session.member.display_name,
      global_name: session.member.display_name,
      avatar_url: session.user.avatar_url,
      avatar: session.user.avatar_url,
      image: session.user.avatar_url,
      picture: session.user.avatar_url,
      isStaff: false,
      guild_id: guildId || session.selectedGuildId || null,
      verification_label: session.member.verification_label,
      access_label: session.member.access_label,
      role_names: session.member.roles,
    },
    member: {
      guild_id: guildId || session.selectedGuildId || null,
      user_id: session.user.discord_id,
      username: session.user.username,
      display_name: session.member.display_name,
      avatar_url: session.user.avatar_url,
      role_names: session.member.roles,
      role_ids: session.member.roleIds,
      has_unverified: session.member.has_unverified_role,
      has_verified_role: session.member.has_verified_role,
      has_staff_role: session.member.has_staff_role,
      role_state: "dashboard_auth",
      role_state_reason: "Loaded from guild-scoped dashboard route.",
    },
    categories: [],
    recentTickets: [],
    recentActivity: [],
    verificationFlags: [],
    verificationTokens: [],
    vcSessions: [],
    stats: { ticket_count: 0, activity_count: 0, verification_flag_count: 0, verification_token_count: 0, vc_session_count: 0, last_activity_at: null },
  };
}

function GuildMismatchState({ routeGuildId, selectedGuildId }: { routeGuildId: string; selectedGuildId: string }) {
  return (
    <main className="auth-state-page">
      <div className="card auth-state-card">
        <div className="muted auth-state-eyebrow">Server Context Required</div>
        <h1>Open this server from the picker</h1>
        <p className="muted">
          This dashboard URL is for server {routeGuildId}, but your active selected server is {selectedGuildId || "not set"}. Pick the server from Servers first so access is verified cleanly.
        </p>
        <div className="auth-state-actions">
          <Link href="/servers" className="button primary">Choose Server</Link>
          <Link href="/auth-status" className="button ghost">View Account</Link>
        </div>
      </div>
    </main>
  );
}

/* ------------------------------------------------------------ home data */

type TicketRow = Record<string, unknown>;

function ticketIsClaimed(ticket: TicketRow): boolean {
  if (clean(ticket.status).toLowerCase() === "claimed") return true;
  return ["claimed_by", "assigned_to"].some((key) => {
    const text = clean(ticket[key]).toLowerCase();
    return Boolean(text) && !["0", "none", "null"].includes(text);
  });
}

function waitingLabel(createdAt: unknown): string | null {
  const ts = Date.parse(clean(createdAt));
  if (!Number.isFinite(ts)) return null;
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours < 24) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const dayRest = hours % 24;
  return dayRest ? `${days}d ${dayRest}h` : `${days}d`;
}

function ticketAgeMinutes(createdAt: unknown): number | null {
  const ts = Date.parse(clean(createdAt));
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((Date.now() - ts) / 60000));
}

function buildNeeds(staffData: DashboardPayload): { needs: HomeNeed[]; waitingOver30: number; unclaimed: number } {
  const rows = (Array.isArray(staffData.activeTickets) ? staffData.activeTickets : Array.isArray(staffData.tickets) ? staffData.tickets : []) as TicketRow[];
  const active = rows.filter((ticket) => ["open", "claimed"].includes(clean(ticket.status).toLowerCase() || "open"));
  const sorted = [...active].sort((a, b) => {
    const claimedDiff = Number(ticketIsClaimed(a)) - Number(ticketIsClaimed(b));
    if (claimedDiff !== 0) return claimedDiff;
    const aTs = Date.parse(clean(a.created_at)) || 0;
    const bTs = Date.parse(clean(b.created_at)) || 0;
    return aTs - bTs;
  });

  let waitingOver30 = 0;
  let unclaimed = 0;
  for (const ticket of active) {
    if (ticketIsClaimed(ticket)) continue;
    unclaimed += 1;
    const age = ticketAgeMinutes(ticket.created_at);
    if (age !== null && age > 30) waitingOver30 += 1;
  }

  const needs: HomeNeed[] = sorted.slice(0, 3).map((ticket) => {
    const id = clean(ticket.id);
    const numeric = /^\d{1,7}$/.test(id);
    const category = clean(ticket.category);
    const title = clean(ticket.title);
    const username = clean(ticket.username);
    const subject = category || (title && title !== "Ticket" ? title : username ? `${username}'s ticket` : "Support");
    const waiting = waitingLabel(ticket.created_at);
    const claimed = ticketIsClaimed(ticket);
    return {
      id: id || subject,
      title: `Ticket ${numeric ? `#${id}` : ""} — ${subject}`.replace(" — ", " — "),
      meta: [waiting ? `Waiting ${waiting}` : null, claimed ? "claimed" : "unclaimed"].filter(Boolean).join(" · "),
      href: id ? `/tickets/${encodeURIComponent(id)}` : "/servers",
    };
  });

  return { needs, waitingOver30, unclaimed };
}

function greetingWord(): string {
  try {
    const hour = Number(
      new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" }).format(new Date())
    );
    if (Number.isFinite(hour)) {
      if (hour < 12) return "Good morning";
      if (hour < 18) return "Good afternoon";
      return "Good evening";
    }
  } catch {
    /* fall through */
  }
  return "Good evening";
}

async function buildHomeData(session: DashboardAuthSession, guildId: string): Promise<HomeData> {
  const base = dashboardBaseHref(guildId);
  const [staffData, serversPayload, overview] = await Promise.all([
    fetchDashboardJson("/api/staff/dashboard", buildFallbackStaffData(session, guildId)),
    fetchDashboardJson("/api/servers", {}),
    (async (): Promise<ServerOverview | null> => {
      try {
        return await getServerOverview(guildId);
      } catch {
        return null;
      }
    })(),
  ]);

  const serverRows = Array.isArray(serversPayload.servers) ? (serversPayload.servers as Record<string, unknown>[]) : [];
  const selectedRow = serverRows.find((row) => row.selected || clean(row.id) === guildId) || null;
  const serverName = clean(selectedRow?.name) || "Your server";

  const members = overview
    ? await memberCounts(guildId, overview.config).catch(() => ({ tracked: null, verified: null, unverified: null }))
    : { tracked: null, verified: null, unverified: null };

  const { needs, waitingOver30 } = buildNeeds(staffData);
  const counts = (staffData.counts || {}) as Record<string, unknown>;
  const warnsToday = Number(counts.warnsToday || 0);
  const raidAlerts = Number(counts.raidAlerts || 0);
  const fraudFlags = Number(counts.fraudFlags || 0);

  const recentJoins = Array.isArray(staffData.recentJoins) ? (staffData.recentJoins as Record<string, unknown>[]) : [];
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const joinsThisWeek = recentJoins.filter((row) => {
    const ts = Date.parse(clean(row.joined_at) || clean(row.created_at));
    return Number.isFinite(ts) && ts >= weekAgo;
  }).length;

  const tickets = overview?.stats.tickets;
  const openTicketsLabel = tickets?.known ? String(tickets.open) : "—";
  const openTicketsDelta =
    waitingOver30 > 0
      ? `${waitingOver30} waiting over 30 min`
      : tickets?.known && tickets.claimed > 0
        ? `${tickets.claimed} claimed`
        : "Queue is clear";

  const heroTag = !overview
    ? { heroTagLabel: "Live state unavailable", heroTagTone: "ghost" as const }
    : overview.setup.setupCompleted
      ? { heroTagLabel: "All systems live", heroTagTone: "on" as const }
      : overview.setup.hasConfigRow
        ? { heroTagLabel: "Setup in progress", heroTagTone: "warn" as const }
        : { heroTagLabel: "Setup not started", heroTagTone: "warn" as const };

  const protectionOn = Boolean(overview?.antiNuke.enabled && overview?.spamGuard.enabled);
  const headline = !overview
    ? `${greetingWord()} — ${serverName}.`
    : protectionOn
      ? `${greetingWord()} — ${serverName} is calm.`
      : `${greetingWord()} — ${serverName} needs a look.`;

  const heroLine = !overview
    ? "Live server state couldn't be loaded just now — every page in the sidebar still works."
    : [
        needs.length ? `${needs.length} ticket${needs.length === 1 ? "" : "s"} need${needs.length === 1 ? "s" : ""} you` : "No tickets need you",
        overview.antiNuke.enabled ? "anti-nuke is on" : "anti-nuke is off",
        overview.spamGuard.enabled ? "SpamGuard is on" : "SpamGuard is off",
      ].join(" · ") + ".";

  // Same live protection read the Protection page uses (Slice 2): raid and
  // security-depth state parsed from this guild's config by the exact
  // functions behind getProtectionLiveState — no second source.
  const raid = overview ? raidFromConfig(overview.config) : null;
  const secDepth = overview ? securityDepthFromConfig(overview.config) : null;
  const honeypotOn = Boolean(secDepth?.honeypotChannelId);

  const protectionRows: HomeProtectionRow[] = !overview
    ? [{ name: "Protection state", note: "Live state couldn't be loaded just now.", tagLabel: "Unavailable", tagTone: "ghost" }]
    : [
        {
          name: "Anti-nuke",
          note: overview.antiNuke.enabled ? (overview.antiNuke.mode === "alert" ? "Alert only" : "Contain mode") : undefined,
          tagLabel: overview.antiNuke.enabled ? "On" : "Off",
          tagTone: overview.antiNuke.enabled ? "on" : "ghost",
        },
        {
          name: "SpamGuard",
          note: overview.spamGuard.enabled ? overview.spamGuard.mode.replace(/_/g, " ") : undefined,
          tagLabel: overview.spamGuard.enabled ? "On" : "Off",
          tagTone: overview.spamGuard.enabled ? "on" : "ghost",
        },
        {
          name: "Honeypot channel",
          note: honeypotOn
            ? secDepth?.honeypotAction === "kick"
              ? "Kick on post"
              : `Timeout ${secDepth?.honeypotTimeoutMinutes ?? 60} min on post`
            : "No trap channel set",
          tagLabel: honeypotOn ? "On" : "Off",
          tagTone: honeypotOn ? "on" : "ghost",
          extraOnMobile: true,
        },
        {
          name: "Raid mode",
          note: raid?.active
            ? raid.until
              ? `Until ${new Date(raid.until).toLocaleString()}`
              : "Active now"
            : secDepth?.raidModeEnabled
              ? "Auto-start on RaidGuard alert"
              : undefined,
          tagLabel: raid?.active ? "On" : "Off",
          tagTone: raid?.active ? "warn" : "ghost",
          extraOnMobile: true,
        },
        {
          name: "Quarantines",
          note: "Actions recorded by the bot",
          tagLabel: String(overview.stats.quarantines),
          tagTone: overview.stats.quarantines > 0 ? "warn" : "ghost",
        },
      ];

  return {
    serverName,
    headline,
    ...heroTag,
    heroLine,
    stats: [
      {
        key: "Members",
        value: members.tracked !== null ? String(members.tracked) : "—",
        delta:
          members.tracked === null
            ? "Member count isn't available right now"
            : joinsThisWeek > 0
              ? `+${joinsThisWeek} joined this week`
              : "Tracked by Dank Shield",
        href: `${base}/members`,
      },
      {
        key: "Online now",
        value: "—",
        delta: "Presence isn't reported yet — it lands with Analytics",
      },
      { key: "Open tickets", value: openTicketsLabel, delta: openTicketsDelta },
      {
        key: "Warns today",
        value: String(warnsToday),
        delta: `${raidAlerts} raid alert${raidAlerts === 1 ? "" : "s"} · ${fraudFlags} fraud flag${fraudFlags === 1 ? "" : "s"}`,
      },
    ],
    needs,
    needsQueueHref: `${base}/tickets#tickets`,
    protectionRows,
    protectionHref: `${base}/protection`,
    engagementHref: `${base}/engagement`,
  };
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GuildDashboardPage({ params }: PageProps) {
  const routeGuildId = clean(params.guildId);
  const session = await safeDashboardAuthSession();
  if (!session) return <AuthStatePage variant="login" showReset={true} showBack={false} />;

  const selectedGuildId = clean(session.selectedGuildId);
  if (!routeGuildId || selectedGuildId !== routeGuildId) {
    return <GuildMismatchState routeGuildId={routeGuildId || "unknown"} selectedGuildId={selectedGuildId} />;
  }

  if (session.isStaff) {
    const homeData = await buildHomeData(session, routeGuildId);
    return (
      <AppShell guildId={routeGuildId}>
        <HomeView data={homeData} />
      </AppShell>
    );
  }

  const userData = await fetchDashboardJson("/api/user/dashboard", buildFallbackUserData(session, routeGuildId));
  // Slice 10 — the member view renders in the same revamp shell as the
  // staff view (member content, staff destinations simply never resolve
  // for a non-staff session). UserDashboardClient no longer renders its
  // own Topbar/MobileBottomNav chrome.
  return (
    <AppShell guildId={routeGuildId}>
      <UserDashboardClient initialData={userData} />
    </AppShell>
  );
}
