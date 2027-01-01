import { createServerSupabase } from "@/lib/supabase-server";
import { cfgBool, cfgString, type GuildConfig } from "@/lib/guildConfig";
import { discordBotFetch } from "@/lib/discord-api";

// Live protection state for the revamped Protection page — every value is
// read from the same storage the bot itself reads:
// - Panic / raid state: guild_configs keys written ONLY by the bot's
//   panic_mode_runtime / security_depth_runtime (panic_mode_*,
//   raid_mode_until). The dashboard never writes these keys: engaging
//   panic also snapshots and rewrites channel overwrites and pauses
//   invites, which only the bot can do, so the dashboard queues a
//   bot_command and the bot runs its own engage/lift.
// - Security-depth settings: the `security_depth_v1` object inside the
//   guild config (bot: services/security_depth_service.py). Mirrors the
//   bot's parse_settings defaults + clamps exactly.
// - Quarantine: public.dank_quarantine_role_saves, the role saves the
//   bot's AntiNuke containment writes (restored_at null = still held).

export const SECURITY_DEPTH_KEY = "security_depth_v1";

export type SecurityDepthSettings = {
  panicAutoTrigger: boolean;
  panicAutoLiftMinutes: number; // 0 = never auto-lift
  raidModeEnabled: boolean;
  raidMinAccountAgeDays: number;
  raidDurationMinutes: number;
  honeypotChannelId: string;
  honeypotAction: "timeout" | "kick";
  honeypotTimeoutMinutes: number;
};

export const SECURITY_DEPTH_DEFAULTS: SecurityDepthSettings = {
  panicAutoTrigger: false,
  panicAutoLiftMinutes: 15,
  raidModeEnabled: false,
  raidMinAccountAgeDays: 7,
  raidDurationMinutes: 30,
  honeypotChannelId: "",
  honeypotAction: "timeout",
  honeypotTimeoutMinutes: 60,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

/** Mirror of the bot's security_depth_service.parse_settings. */
export function securityDepthFromConfig(config: GuildConfig): SecurityDepthSettings {
  const raw = isRecord(config?.[SECURITY_DEPTH_KEY]) ? (config[SECURITY_DEPTH_KEY] as Record<string, unknown>) : {};
  const defaults = SECURITY_DEPTH_DEFAULTS;
  let lift = Number(raw.panic_auto_lift_minutes);
  if (!Number.isFinite(lift)) lift = defaults.panicAutoLiftMinutes;
  lift = lift <= 0 ? 0 : Math.min(240, Math.trunc(lift));
  const action = String(raw.honeypot_action || "timeout").trim().toLowerCase();
  const channelId = String(raw.honeypot_channel_id ?? "").trim();
  return {
    panicAutoTrigger: raw.panic_auto_trigger === true,
    panicAutoLiftMinutes: lift,
    raidModeEnabled: raw.raid_mode_enabled === true,
    raidMinAccountAgeDays: clampInt(raw.raid_min_account_age_days, defaults.raidMinAccountAgeDays, 1, 90),
    raidDurationMinutes: clampInt(raw.raid_duration_minutes, defaults.raidDurationMinutes, 5, 240),
    honeypotChannelId: /^\d+$/.test(channelId) && channelId !== "0" ? channelId : "",
    honeypotAction: action === "kick" ? "kick" : "timeout",
    honeypotTimeoutMinutes: clampInt(raw.honeypot_timeout_minutes, defaults.honeypotTimeoutMinutes, 1, 40320),
  };
}

/** Shape the bot's settings_payload writes for security_depth_v1. */
export function securityDepthToConfig(settings: SecurityDepthSettings): Record<string, unknown> {
  return {
    panic_auto_trigger: settings.panicAutoTrigger,
    panic_auto_lift_minutes: settings.panicAutoLiftMinutes,
    raid_mode_enabled: settings.raidModeEnabled,
    raid_min_account_age_days: settings.raidMinAccountAgeDays,
    raid_duration_minutes: settings.raidDurationMinutes,
    honeypot_channel_id: settings.honeypotChannelId ? Number(settings.honeypotChannelId) : 0,
    honeypot_action: settings.honeypotAction,
    honeypot_timeout_minutes: settings.honeypotTimeoutMinutes,
  };
}

export type PanicState = {
  active: boolean;
  engagedAt: string | null;
  engagedBy: string | null;
};

export function panicFromConfig(config: GuildConfig): PanicState {
  return {
    active: cfgBool(config, "panic_mode_active", false),
    engagedAt: cfgString(config, "panic_mode_engaged_at") || null,
    engagedBy: cfgString(config, "panic_mode_engaged_by") || null,
  };
}

export type RaidState = {
  active: boolean;
  until: string | null;
};

export function raidFromConfig(config: GuildConfig, now = new Date()): RaidState {
  const untilRaw = cfgString(config, "raid_mode_until");
  if (!untilRaw) return { active: false, until: null };
  const until = new Date(untilRaw);
  if (Number.isNaN(until.getTime())) return { active: false, until: null };
  return { active: until.getTime() > now.getTime(), until: until.toISOString() };
}

export type QuarantineEntry = {
  userId: string;
  username: string | null;
  roleCount: number;
  reason: string;
  heldAt: string | null;
};

export type QuarantineList = {
  available: boolean;
  entries: QuarantineEntry[];
};

/** Pending (unrestored) quarantine role saves for one guild. */
export async function listQuarantine(guildId: string): Promise<QuarantineList> {
  const gid = String(guildId || "").trim();
  if (!gid) return { available: false, entries: [] };
  const supabase = createServerSupabase();
  try {
    const { data, error } = await supabase
      .from("dank_quarantine_role_saves")
      .select("user_id, role_ids, reason, created_at")
      .eq("guild_id", gid)
      .is("restored_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return { available: false, entries: [] };
    const rows = Array.isArray(data) ? data : [];
    const entries: QuarantineEntry[] = rows.map((row) => {
      const record = row as Record<string, unknown>;
      const roleIds = Array.isArray(record.role_ids) ? record.role_ids : [];
      return {
        userId: String(record.user_id ?? ""),
        username: null,
        roleCount: roleIds.length,
        reason: String(record.reason ?? "").trim(),
        heldAt: record.created_at ? String(record.created_at) : null,
      };
    });
    // Best-effort name lookup from the bot's member table; a missing name
    // never blocks the list (the ID is the truth the bot restores by).
    if (entries.length) {
      try {
        const { data: members, error: memberError } = await supabase
          .from("guild_members")
          .select("*")
          .eq("guild_id", gid)
          .in("user_id", entries.map((entry) => entry.userId));
        if (!memberError && Array.isArray(members)) {
          const byId = new Map<string, string>();
          for (const member of members as Record<string, unknown>[]) {
            const name = String(member.display_name || member.username || member.global_name || "").trim();
            if (name) byId.set(String(member.user_id ?? ""), name);
          }
          for (const entry of entries) entry.username = byId.get(entry.userId) || null;
        }
      } catch {
        /* names are decoration; the list stands without them */
      }
    }
    return { available: true, entries };
  } catch {
    return { available: false, entries: [] };
  }
}

export type GuildTextChannel = { id: string; name: string };

/** Text channels for the honeypot picker, via the bot token. */
export async function listGuildTextChannels(guildId: string): Promise<GuildTextChannel[]> {
  const gid = String(guildId || "").trim();
  if (!gid) return [];
  try {
    const channels = (await discordBotFetch(`/guilds/${encodeURIComponent(gid)}/channels`)) as
      | Record<string, unknown>[]
      | null;
    if (!Array.isArray(channels)) return [];
    return channels
      .filter((channel) => channel && (channel.type === 0 || channel.type === 5))
      .map((channel) => ({ id: String(channel.id || ""), name: String(channel.name || "") }))
      .filter((channel) => channel.id && channel.name)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export type ProtectionLiveState = {
  panic: PanicState;
  raid: RaidState;
  settings: SecurityDepthSettings;
  quarantine: QuarantineList;
  channels: GuildTextChannel[];
};

export async function getProtectionLiveState(guildId: string, config: GuildConfig): Promise<ProtectionLiveState> {
  const [quarantine, channels] = await Promise.all([listQuarantine(guildId), listGuildTextChannels(guildId)]);
  return {
    panic: panicFromConfig(config),
    raid: raidFromConfig(config),
    settings: securityDepthFromConfig(config),
    quarantine,
    channels,
  };
}
