import type { ReactNode } from "react";
import Link from "next/link";
import AppShell from "@/components/shell/AppShell";
import HomeView, { type HomeData, type HomeNeed, type HomeProtectionRow } from "@/components/home/HomeView";
import UserDashboardClient from "@/components/UserDashboardClient";
import AuthStatePage from "@/components/dashboard/AuthStatePage";
import { getDashboardAuthSession, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { getServerOverview } from "@/lib/serverState";
import { countRows, dashboardSummary, homeTickets } from "@/lib/dashboardSummary";
import { createServerSupabase } from "@/lib/supabase-server";
import { readUserDashboard, viewerFromSession } from "@/lib/userDashboard";
import { panicFromConfig, raidFromConfig, securityDepthFromConfig } from "@/lib/protectionLive";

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

function buildFallbackUserData(session: DashboardAuthSession, guildId: string): DashboardPayload {
  return {
    ok: false,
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

function buildNeeds(active: TicketRow[], base: string) {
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
    const subject = title && title !== "Ticket" ? title : category || (username ? `${username}'s ticket` : "Support");
    const waiting = waitingLabel(ticket.created_at);
    const claimed = ticketIsClaimed(ticket);
    return {
      id: id || subject,
      title: numeric ? `#${id} · ${subject}` : subject,
      meta: [waiting ? `Waiting ${waiting}` : null, claimed ? "claimed" : "unclaimed"].filter(Boolean).join(" · "),
      href: id ? `${base}/tickets?t=${encodeURIComponent(id)}` : `${base}/tickets`,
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

async function buildHomeData(session: DashboardAuthSession, guildId: string) {
  const base = dashboardBaseHref(guildId);
  const db = createServerSupabase();
  const now = Date.now();
  const since = (days: number) => new Date(now - days * 86400000).toISOString();
  const count = (table: string) => db.from(table).select("*", { count: "exact", head: true }).eq("guild_id", guildId);
  const overviewRead = getServerOverview(guildId).catch(() => null);
  const ticketsRead = homeTickets(guildId);
  const [overview, tickets, joinsThisWeek, warnsToday, summary] = await Promise.all([
    overviewRead,
    ticketsRead,
    countRows(count("member_joins").gte("joined_at", since(7))),
    countRows(count("warns").gte("created_at", since(1))),
    dashboardSummary(session, { tickets: ticketsRead, config: overviewRead.then(value => value?.config ?? null) }),
  ]);
  const { raidAlerts, fraudFlags } = summary;
  const serverName = summary.server.name;
  const { needs, waitingOver30, unclaimed } = buildNeeds(tickets.rows, base);
  const openTicketsDelta = tickets.total === null ? "Queue unavailable"
    : tickets.total === 0 ? "Queue is clear"
    : waitingOver30 > 0 ? `${waitingOver30} waiting over 30 min`
    : tickets.total > tickets.rows.length ? "View queue"
    : unclaimed ? `${unclaimed} unclaimed` : "All claimed";

  // Same live protection read the Protection page uses (Slice 2): raid,
  // panic and security-depth state parsed from this guild's config by
  // the exact functions behind getProtectionLiveState — no second
  // source. Computed before the headline because active panic/raid is
  // one of the only things that may call for a look.
  const raid = overview ? raidFromConfig(overview.config) : null;
  const panic = overview ? panicFromConfig(overview.config) : null;
  const secDepth = overview ? securityDepthFromConfig(overview.config) : null;
  const honeypotOn = Boolean(secDepth?.honeypotChannelId);

  // Setup reads as complete when the setup flow's own flag is set OR
  // the core pieces it exists to configure are all actually in place —
  // never from the setup_completed flag alone, so a fully configured
  // server that never ticked the flag doesn't wear a permanent warn.
  const setupDone = Boolean(
    overview?.setup.setupCompleted ||
      (overview?.setup.verifyChannelSet && overview?.setup.verifiedRoleSet && overview?.setup.unverifiedRoleSet)
  );
  const heroTag = !overview
    ? { heroTagLabel: "Live state unavailable", heroTagTone: "ghost" as const }
    : setupDone
      ? { heroTagLabel: "All systems live", heroTagTone: "on" as const }
      : overview.setup.hasConfigRow
        ? { heroTagLabel: "Setup in progress", heroTagTone: "warn" as const }
        : { heroTagLabel: "Setup not started", heroTagTone: "warn" as const };

  // "Needs a look" is reserved for something actively happening:
  // panic engaged, a raid in progress, or an unclaimed ticket waiting
  // over 30 minutes. Anti-nuke or SpamGuard being deliberately off is
  // a configuration choice, not an incident, and reads neutral.
  const needsLook = Boolean(panic?.active || raid?.active || waitingOver30 > 0);
  const headline = !overview
    ? `${greetingWord()} — ${serverName}.`
    : needsLook
      ? `${greetingWord()} — ${serverName} needs a look.`
      : `${greetingWord()} — ${serverName} is calm.`;

  const heroLine = !overview
    ? "Live server state couldn't be loaded just now — every page in the sidebar still works."
    : [
        tickets.total === null ? "Queue unavailable" : `${tickets.total} active ticket${tickets.total === 1 ? "" : "s"}`,
        overview.antiNuke.enabled ? "anti-nuke is on" : "anti-nuke is off",
        overview.spamGuard.enabled ? "SpamGuard is on" : "SpamGuard is off",
      ].join(" · ") + ".";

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
          // Inactive raid mode is the normal standby state, not a
          // protection switched off — label it neutrally.
          tagLabel: raid?.active ? "On" : "Standby",
          tagTone: raid?.active ? "warn" : "ghost",
          extraOnMobile: true,
        },
        {
          name: "Quarantines",
          note: "Actions recorded by the bot",
          tagLabel: String(overview.stats.quarantines),
          // Historical action count, not a live alert — always neutral.
          tagTone: "ghost",
        },
      ];

  const data: HomeData = {
    serverName,
    headline,
    ...heroTag,
    heroLine,
    // The Members stat is NOT in this array: HomeMembersStat renders it
    // client-side from the bot's members_snapshot (the Members tab's
    // source). The guild_members mirror count that used to sit here
    // only counts bot-synced rows and drifts from the real total.
    membersHref: `${base}/members`,
    membersDelta: joinsThisWeek > 0 ? `+${joinsThisWeek} joined this week` : "From the bot's live roster",
    // The Online-now stat is NOT in this array either: HomeOnlineStat
    // renders it client-side from the same members_snapshot (the bot
    // only has presence data since it started running with the
    // presences intent; a server-rendered placeholder here hardcoded
    // "Presence unavailable" even once the data existed).
    onlineHref: `${base}/members`,
    stats: [
      { key: "Open tickets", value: String(tickets.total ?? "—"), delta: openTicketsDelta, href: `${base}/tickets` },
      {
        key: "Warns today",
        value: String(warnsToday ?? "—"),
        delta: `${raidAlerts ?? "—"} raid alert${raidAlerts === 1 ? "" : "s"} · ${fraudFlags ?? "—"} fraud flag${fraudFlags === 1 ? "" : "s"}`,
      },
    ],
    needs,
    ticketTotal: tickets.total,
    needsQueueHref: `${base}/tickets`,
    protectionRows,
    protectionHref: `${base}/protection`,
    engagementHref: `${base}/engagement`,
  };
  return { data, summary };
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
    const { data, summary } = await buildHomeData(session, routeGuildId);
    return (
      <AppShell guildId={routeGuildId} initialSummary={summary}>
        <HomeView data={data} />
      </AppShell>
    );
  }

  const userData = await readUserDashboard(viewerFromSession(session, routeGuildId), routeGuildId, "support")
    .catch(() => buildFallbackUserData(session, routeGuildId));
  return <UserDashboardClient key={routeGuildId} initialData={userData} />;
}
