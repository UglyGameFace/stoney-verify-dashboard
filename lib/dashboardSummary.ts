import { discordBotFetch, discordUserFetch } from "@/lib/discord-api";
import { hasManageGuildPermission, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { createServerSupabase } from "@/lib/supabase-server";
import { readGuildConfig } from "@/lib/guildConfig";
import { panicFromConfig } from "@/lib/protectionLive";
import { ACTIVE_TICKET_STATUSES } from "@/lib/memberTickets";

export async function countRows(query: PromiseLike<{ error?: unknown; count: number | null }>) {
  try {
    const { count, error } = await query;
    return error || count == null ? null : count;
  } catch {
    return null;
  }
}

export function alertCounts(guildId: string) {
  const db = createServerSupabase();
  const since = new Date(Date.now() - 86400000).toISOString();
  const count = (table: string) => db.from(table).select("*", { count: "exact", head: true }).eq("guild_id", guildId);
  return Promise.all([
    countRows(count("raid_events").gte("created_at", since)),
    // Same 24h window as raid_events: without it, every flag ever
    // raised (including long-handled ones) lights the shell's
    // Protection pill forever. verification_flags has no resolved
    // column to filter on, so recency is the honest bound.
    countRows(count("verification_flags").eq("flagged", true).gte("created_at", since)),
  ]);
}

type Guild = { id: string; name?: string; icon?: string; owner?: boolean; permissions?: string };

// Reuse the existing Discord client's per-token list cache. Only the selected
// server's presentation data goes to the browser. Selection and permissions
// are checked by the caller, never inferred from these display fields.
async function serverLabel(session: DashboardAuthSession) {
  const [bot, user] = await Promise.all([
    discordBotFetch("/users/@me/guilds").catch(() => null),
    // Manager proof deliberately bypasses the rate-limited user guild
    // list during authentication. Don't request it just to show a badge.
    session.bearer && session.authContext.access_source !== "selected_server_access_proof"
      ? discordUserFetch("/users/@me/guilds", session.bearer).catch(() => null)
      : null,
  ]);
  const id = session.selectedGuildId;
  const installed = new Set<string>(Array.isArray(bot) ? bot.map((g: Guild) => g.id) : []);
  const guild = (Array.isArray(bot) && bot.find((g: Guild) => g.id === id))
    || (Array.isArray(user) && user.find((g: Guild) => g.id === id));
  const icon = String(guild?.icon || "");
  return {
    name: String(guild?.name || "Your server"),
    icon: icon ? `https://cdn.discordapp.com/icons/${id}/${icon}.${icon.startsWith("a_") ? "gif" : "png"}?size=128` : "",
    installed: installed.has(id) ? true : null,
    installedCount: Array.isArray(bot) && Array.isArray(user)
      ? user.filter((g: Guild) => installed.has(g.id) && hasManageGuildPermission(g)).length
      : null,
  };
}

export function activeTickets(guildId: string, columns: string, head = false) {
  return createServerSupabase().from("tickets").select(columns, { count: "exact", head })
    .eq("guild_id", guildId).in("status", ACTIVE_TICKET_STATUSES);
}

export async function homeTickets(guildId: string) {
  try {
    const { data, error, count } = await activeTickets(guildId, "id,title,username,category,created_at,claimed_by,assigned_to,status")
      .order("created_at", { ascending: true }).limit(300);
    if (!error && Array.isArray(data)) return { rows: data, total: count ?? data.length };
  } catch {
    // An unavailable queue must never appear to be clear.
  }
  return { rows: [], total: null };
}

export async function dashboardSummary(
  session: DashboardAuthSession,
  home?: { tickets: ReturnType<typeof homeTickets>; config: Promise<Record<string, unknown> | null> },
) {
  const guildId = session.selectedGuildId;
  const [server, [raidAlerts, fraudFlags], openTickets, config] = await Promise.all([
    serverLabel(session),
    alertCounts(guildId),
    home ? home.tickets.then(result => result.total) : countRows(activeTickets(guildId, "id", true)),
    home ? home.config : readGuildConfig(guildId).then(result => result.config),
  ]);
  return {
    guildId, server, openTickets, raidAlerts, fraudFlags,
    panic: config ? panicFromConfig(config) : null,
    avatarUrl: session.user.avatar_url || "",
    avatarInitial: (session.user.global_name || session.user.username || "?").charAt(0).toUpperCase(),
  };
}

export type DashboardSummary = Awaited<ReturnType<typeof dashboardSummary>>;
