import { createServerSupabase } from "@/lib/supabase-server";
import { readGuildConfig, cfgBool, cfgInt, cfgList, cfgString, type GuildConfig } from "@/lib/guildConfig";
import { readSpamGuardSettings, type SpamGuardSettings } from "@/lib/spamGuard";
import { getGuildProLink, type GuildProLink } from "@/lib/membership";

// Aggregated, truthful per-server state for the dashboard's server surfaces.
// Every value comes from storage the current bot itself reads or writes:
// guild_configs (bot config), guild_security_settings (SpamGuard), the
// security_stats_counts payload inside guild_configs (the same numbers the
// bot paints into its Server Stats channels), the tickets table (counted
// with the bot's own rules from security_stats.py), guild_members, and
// member_events.

export type AntiNukeState = {
  enabled: boolean;
  mode: "alert" | "contain";
  windowSeconds: number;
  channelDeleteThreshold: number;
  roleDeleteThreshold: number;
  banThreshold: number;
  kickThreshold: number;
  webhookCreateThreshold: number;
  protectRoleEscalation: boolean;
  trustedUserCount: number;
  trustedRoleCount: number;
  trustedBotCount: number;
};

// Mirrors stoney_verify/anti_nuke.py ANTI_NUKE_DEFAULTS + normalize clamps.
export function antiNukeFromConfig(config: GuildConfig): AntiNukeState {
  const modeRaw = cfgString(config, "antinuke_mode", "contain").toLowerCase();
  const clamp = (key: string, fallback: number, min: number, max: number) =>
    Math.min(max, Math.max(min, cfgInt(config, key, fallback)));
  return {
    enabled: cfgBool(config, "antinuke_enabled", false),
    mode: modeRaw === "alert" ? "alert" : "contain",
    windowSeconds: clamp("antinuke_window_seconds", 15, 5, 120),
    channelDeleteThreshold: clamp("antinuke_channel_delete_threshold", 2, 2, 25),
    roleDeleteThreshold: clamp("antinuke_role_delete_threshold", 2, 2, 25),
    banThreshold: clamp("antinuke_ban_threshold", 3, 2, 25),
    kickThreshold: clamp("antinuke_kick_threshold", 3, 2, 25),
    webhookCreateThreshold: clamp("antinuke_webhook_create_threshold", 2, 2, 25),
    protectRoleEscalation: cfgBool(config, "antinuke_protect_role_escalation", true),
    trustedUserCount: cfgList(config, "antinuke_trusted_user_ids").length,
    trustedRoleCount: cfgList(config, "antinuke_trusted_role_ids").length,
    trustedBotCount: cfgList(config, "antinuke_trusted_bot_ids").length,
  };
}

export type TicketCounts = { open: number; claimed: number; closed: number; known: boolean };

// Same counting rules as security_stats._ticket_status_counts_from_rows():
// statuses open/claimed (active/reopened fold into open); claimed is the
// subset of open rows with status "claimed" or an assignee.
export async function ticketCounts(guildId: string): Promise<TicketCounts> {
  const supabase = createServerSupabase();
  const counts: TicketCounts = { open: 0, claimed: 0, closed: 0, known: false };
  try {
    const pageSize = 1000;
    for (let page = 0; page < 200; page += 1) {
      const { data, error } = await supabase
        .from("tickets")
        .select("status,claimed_by,assigned_to")
        .eq("guild_id", String(guildId))
        .range(page * pageSize, page * pageSize + pageSize - 1);
      if (error) return counts;
      const rows = Array.isArray(data) ? data : [];
      for (const row of rows as Record<string, unknown>[]) {
        let status = String(row?.status || "").trim().toLowerCase();
        if (status === "active" || status === "reopened") status = "open";
        const hasAssignee = ["claimed_by", "assigned_to"].some((key) => {
          const text = String(row?.[key] || "").trim().toLowerCase();
          return Boolean(text) && !["0", "none", "null"].includes(text);
        });
        if (status === "open" || status === "claimed") {
          counts.open += 1;
          if (status === "claimed" || hasAssignee) counts.claimed += 1;
        } else if (status === "closed") {
          counts.closed += 1;
        }
      }
      counts.known = true;
      if (rows.length < pageSize) break;
    }
  } catch {
    return counts;
  }
  counts.open = Math.max(counts.open, counts.claimed);
  return counts;
}

export type StatsState = {
  displayEnabled: boolean;
  spamBlocked: number;
  invitesBlocked: number;
  timeoutsIssued: number;
  quarantines: number;
  tickets: TicketCounts;
};

export function statsFromConfig(config: GuildConfig, tickets: TicketCounts): StatsState {
  const raw = (config?.["security_stats_counts"] || {}) as Record<string, unknown>;
  const num = (key: string) => {
    const value = Number(raw?.[key]);
    return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  };
  return {
    displayEnabled: cfgBool(config, "security_stats_display_enabled", false),
    spamBlocked: num("spam_blocked"),
    invitesBlocked: num("invites_blocked"),
    timeoutsIssued: num("timeouts_issued"),
    quarantines: num("quarantines"),
    tickets,
  };
}

export type SetupState = {
  hasConfigRow: boolean;
  setupCompleted: boolean;
  guidedTestConfirmed: number | null;
  features: { key: string; label: string; enabled: boolean | null }[];
  verifyChannelSet: boolean;
  unverifiedRoleSet: boolean;
  verifiedRoleSet: boolean;
  modlogChannelSet: boolean;
  ticketPanelChannelSet: boolean;
};

const SETUP_FEATURE_KEYS: { key: string; label: string }[] = [
  { key: "tickets_enabled", label: "Tickets" },
  { key: "verification_enabled", label: "Verification" },
  { key: "voice_verification_enabled", label: "Voice verification" },
  { key: "id_verify_enabled", label: "ID verification" },
  { key: "moderation_enabled", label: "Moderation" },
];

export function setupFromConfig(config: GuildConfig, hasConfigRow: boolean): SetupState {
  const guided = config?.["setup_guided_test_confirmed"];
  const guidedCount = Array.isArray(guided)
    ? guided.length
    : guided && typeof guided === "object"
      ? Object.values(guided as Record<string, unknown>).filter(Boolean).length
      : null;
  return {
    hasConfigRow,
    setupCompleted: cfgBool(config, "setup_completed", false),
    guidedTestConfirmed: guidedCount,
    features: SETUP_FEATURE_KEYS.map(({ key, label }) => ({
      key,
      label,
      enabled: key in (config || {}) ? cfgBool(config, key, false) : null,
    })),
    verifyChannelSet: Boolean(cfgString(config, "verify_channel_id")),
    unverifiedRoleSet: Boolean(cfgString(config, "unverified_role_id")),
    verifiedRoleSet: Boolean(cfgString(config, "verified_role_id")),
    modlogChannelSet: Boolean(cfgString(config, "modlog_channel_id")),
    ticketPanelChannelSet: Boolean(cfgString(config, "ticket_panel_channel_id")),
  };
}

export type MemberCounts = { tracked: number | null; verified: number | null; unverified: number | null };

export async function memberCounts(guildId: string, config: GuildConfig): Promise<MemberCounts> {
  const supabase = createServerSupabase();
  const out: MemberCounts = { tracked: null, verified: null, unverified: null };
  try {
    const total = await supabase
      .from("guild_members")
      .select("user_id", { count: "exact", head: true })
      .eq("guild_id", String(guildId));
    if (!total.error) out.tracked = Number(total.count || 0);
  } catch {
    /* leave null — the UI says "not available" rather than inventing a number */
  }
  const verifiedRoleId = cfgString(config, "verified_role_id");
  const unverifiedRoleId = cfgString(config, "unverified_role_id");
  const countByRole = async (roleId: string): Promise<number | null> => {
    if (!roleId) return null;
    try {
      const res = await supabase
        .from("guild_members")
        .select("user_id", { count: "exact", head: true })
        .eq("guild_id", String(guildId))
        .contains("role_ids", [roleId]);
      if (res.error) return null;
      return Number(res.count || 0);
    } catch {
      return null;
    }
  };
  out.verified = await countByRole(verifiedRoleId);
  out.unverified = await countByRole(unverifiedRoleId);
  return out;
}

export type IdVerifyResult = {
  userId: string;
  result: string;
  passed: boolean | null;
  provider: string;
  decidedAt: string | null;
};

export type VerificationState = {
  members: MemberCounts;
  recentDecisions: { userId: string; eventType: string; title: string; createdAt: string | null }[];
  idResults: IdVerifyResult[];
};

const PROVIDER_NAMES: Record<string, string> = { didit: "Didit", shufti: "Shufti Pro" };

export async function verificationState(guildId: string, config: GuildConfig): Promise<VerificationState> {
  const supabase = createServerSupabase();
  const members = await memberCounts(guildId, config);
  let recentDecisions: VerificationState["recentDecisions"] = [];
  let idResults: IdVerifyResult[] = [];
  try {
    const { data } = await supabase
      .from("member_events")
      .select("user_id,event_type,title,created_at")
      .eq("guild_id", String(guildId))
      .in("event_type", ["verification_approved", "verification_denied", "verification_resubmit_requested"])
      .order("created_at", { ascending: false })
      .limit(10);
    if (Array.isArray(data)) {
      recentDecisions = data.map((row: Record<string, unknown>) => ({
        userId: String(row.user_id || ""),
        eventType: String(row.event_type || ""),
        title: String(row.title || ""),
        createdAt: row.created_at ? String(row.created_at) : null,
      }));
    }
  } catch {
    /* optional surface — leave empty */
  }
  try {
    // ID verification results: pass/fail + provider + date ONLY. The bot's
    // stored metadata for these events is an allowlist with no document data
    // (verification_new/provider_result.py); the dashboard never selects
    // session refs or anything beyond the three display fields.
    const { data } = await supabase
      .from("member_events")
      .select("user_id,created_at,metadata")
      .eq("guild_id", String(guildId))
      .eq("event_type", "provider_verification_result")
      .order("created_at", { ascending: false })
      .limit(25);
    if (Array.isArray(data)) {
      idResults = data.map((row: Record<string, unknown>) => {
        const meta = (row.metadata || {}) as Record<string, unknown>;
        const result = String(meta.result || "").trim();
        const lower = result.toLowerCase();
        const providerRaw = String(meta.provider || "").trim().toLowerCase();
        return {
          userId: String(row.user_id || ""),
          result: result || "unknown",
          // The bot constrains stored results to approved / declined / other.
          passed: lower === "approved" ? true : lower === "declined" ? false : null,
          provider: PROVIDER_NAMES[providerRaw] || (providerRaw ? providerRaw : "Unknown provider"),
          decidedAt: meta.decided_at ? String(meta.decided_at) : row.created_at ? String(row.created_at) : null,
        };
      });
    }
  } catch {
    /* optional surface — leave empty */
  }
  return { members, recentDecisions, idResults };
}

export type FeatureStatus = {
  key: string;
  label: string;
  state: "on" | "off" | "unknown";
  note: string;
};

export function featuresFromConfig(config: GuildConfig): FeatureStatus[] {
  const has = (key: string) => key in (config || {});
  const boolFeature = (key: string, label: string, note: string): FeatureStatus => ({
    key,
    label,
    state: has(key) ? (cfgBool(config, key, false) ? "on" : "off") : "unknown",
    note,
  });
  const designKeys = Object.keys(config || {}).filter((key) => key.startsWith("design_") || key.startsWith("naming_"));
  return [
    boolFeature("voice_safety_enabled", "Voice Safety", "Per-server switch stored in the bot config. The voice backend itself is enabled by the bot operator."),
    boolFeature("welcome_card_enabled", "Welcome Cards", "Rendered join cards. Off by default until turned on in Discord."),
    {
      key: "design",
      label: "Server Design (naming & styles)",
      state: designKeys.length ? "on" : "unknown",
      note: designKeys.length
        ? "Design settings are saved for this server."
        : "No design settings saved yet — set them from the bot's Design section in Discord.",
    },
    boolFeature("security_stats_inherit_server_design", "Stats follow Server Design", "Server Stats channels inherit the server design when on."),
    {
      key: "embed_studio",
      label: "Embed Studio extras (scheduling, campaigns, recurring)",
      state: "unknown",
      note: "Switched on by the bot operator, not per server — the dashboard cannot read the bot's operator switches, so it does not guess.",
    },
    {
      key: "soundboard",
      label: "Soundboard Studio",
      state: "unknown",
      note: "No per-server on/off setting exists in the bot's config storage — sounds are managed in Discord.",
    },
  ];
}

export type ServerOverview = {
  config: GuildConfig;
  hasConfigRow: boolean;
  setup: SetupState;
  antiNuke: AntiNukeState;
  spamGuard: SpamGuardSettings;
  stats: StatsState;
  pro: GuildProLink;
};

export async function getServerOverview(guildId: string): Promise<ServerOverview> {
  const { config, found } = await readGuildConfig(guildId);
  const [spamGuard, tickets, pro] = await Promise.all([
    readSpamGuardSettings(guildId),
    ticketCounts(guildId),
    getGuildProLink(guildId),
  ]);
  return {
    config,
    hasConfigRow: found,
    setup: setupFromConfig(config, found),
    antiNuke: antiNukeFromConfig(config),
    spamGuard,
    stats: statsFromConfig(config, tickets),
    pro,
  };
}
