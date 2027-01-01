// Leveling snapshot types + normalization for the revamped Engagement
// → Leveling page (Slice 4). The data path mirrors Analytics (Slice 3):
// leveling settings live in the bot's guild config
// (leveling_settings_v1) and XP rows in the bot's own Postgres
// (dank_member_levels) — neither is readable from this dashboard's
// Supabase project. The page queues `leveling_snapshot` /
// `leveling_update_settings` bot_commands; the bot's worker parses and
// writes through the leveling service's own code and, for writes,
// re-reads the config and verifies every patched field before the
// dashboard may say "saved". See app/api/dashboard/leveling/route.ts.

export const ANNOUNCE_MODES = ["channel", "dm", "custom", "off"] as const;
export type AnnounceMode = (typeof ANNOUNCE_MODES)[number];

export const ANNOUNCE_MODE_LABELS: Record<AnnounceMode, string> = {
  channel: "Posted in the channel where they were chatting",
  dm: "Sent to the member in a DM",
  custom: "Posted in a chosen channel",
  off: "Off — no level-up posts",
};

export type LevelingReward = { level: number; roleId: string };
export type LevelingStatrole = { level: number; roleId: string };
export type LevelingTargetMultiplier = { targetId: string; multiplier: number };

export type DoubleXpStatus = {
  state: "active" | "scheduled" | "ended";
  multiplier: number;
  startTs: number;
  endTs: number;
  secondsRemaining: number;
  secondsUntilStart: number;
};

export type LevelingSettings = {
  enabled: boolean;
  voiceXpPerMinute: number;
  globalMultiplier: number;
  rewardMode: "stack" | "replace";
  removeRewardsOnDrop: boolean;
  rewards: LevelingReward[];
  statroles: LevelingStatrole[];
  noXpChannelIds: string[];
  noXpRoleIds: string[];
  channelMultipliers: LevelingTargetMultiplier[];
  roleMultipliers: LevelingTargetMultiplier[];
  announceMode: AnnounceMode;
  announceChannelId: string | null;
  announceMessage: string;
  announcePack: string;
  announcePackLabel: string;
  announcePackSize: number;
  rankCardColor: string; // "" = the bot's default look
  levelAnnounceMessages: { level: number; text: string }[];
  doubleXp: DoubleXpStatus | null;
  /** Fixed bot rule (leveling_service constants) — information, not a setting. */
  messageXp: { min: number; max: number; cooldownSeconds: number };
};

export type LevelingLeaderboardEntry = {
  rank: number;
  userId: string;
  name: string | null;
  xp: number;
  level: number;
  intoLevel: number;
  nextLevelXp: number;
  progressPct: number;
};

export type LevelingPack = { key: string; label: string; size: number };
export type RankCardColor = { key: string; label: string; hex: string };

export type LevelingSnapshot = {
  status: "ok" | "storage_unavailable";
  settings: LevelingSettings;
  leaderboardAvailable: boolean;
  leaderboard: LevelingLeaderboardEntry[];
  packs: LevelingPack[];
  rankCardColors: RankCardColor[];
};

export type GuildChannelOption = { id: string; name: string; kind: "text" | "voice" | "announcement" };
export type GuildRoleOption = { id: string; name: string };

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function idList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(item)).filter((item) => /^\d+$/.test(item));
}

function rewardList(value: unknown): LevelingReward[] {
  if (!isRecord(value)) return [];
  return Object.entries(value)
    .map(([level, roleId]) => ({ level: Math.trunc(num(level)), roleId: clean(roleId) }))
    .filter((row) => row.level >= 2 && /^\d+$/.test(row.roleId))
    .sort((a, b) => a.level - b.level);
}

function statroleList(value: unknown): LevelingStatrole[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((row) => ({ level: Math.trunc(num(row.level)), roleId: clean(row.role_id) }))
    .filter((row) => row.level >= 2 && /^\d+$/.test(row.roleId))
    .sort((a, b) => a.level - b.level || (a.roleId < b.roleId ? -1 : 1));
}

function multiplierList(value: unknown): LevelingTargetMultiplier[] {
  if (!isRecord(value)) return [];
  return Object.entries(value)
    .map(([targetId, multiplier]) => ({ targetId: clean(targetId), multiplier: num(multiplier) }))
    .filter((row) => /^\d+$/.test(row.targetId))
    .sort((a, b) => (a.targetId < b.targetId ? -1 : 1));
}

function overrideList(value: unknown): { level: number; text: string }[] {
  if (!isRecord(value)) return [];
  return Object.entries(value)
    .map(([level, text]) => ({ level: Math.trunc(num(level)), text: clean(text) }))
    .filter((row) => row.level >= 2 && row.text)
    .sort((a, b) => a.level - b.level);
}

/** Normalize a bot settings block (snapshot or write read-back). */
export function levelingSettingsFromBlock(raw: unknown): LevelingSettings | null {
  if (!isRecord(raw)) return null;
  const mode = clean(raw.announce_mode).toLowerCase();
  const dxp = isRecord(raw.double_xp_status) ? raw.double_xp_status : null;
  const dxpState = dxp ? clean(dxp.state).toLowerCase() : "";
  const messageXp = isRecord(raw.message_xp) ? raw.message_xp : {};
  return {
    enabled: raw.enabled === true,
    voiceXpPerMinute: Math.trunc(num(raw.voice_xp_per_minute)),
    globalMultiplier: num(raw.global_multiplier) || 0,
    rewardMode: clean(raw.reward_mode).toLowerCase() === "replace" ? "replace" : "stack",
    removeRewardsOnDrop: raw.remove_rewards_on_drop === true,
    rewards: rewardList(raw.rewards),
    statroles: statroleList(raw.statroles),
    noXpChannelIds: idList(raw.no_xp_channel_ids),
    noXpRoleIds: idList(raw.no_xp_role_ids),
    channelMultipliers: multiplierList(raw.channel_multipliers),
    roleMultipliers: multiplierList(raw.role_multipliers),
    announceMode: (ANNOUNCE_MODES as readonly string[]).includes(mode) ? (mode as AnnounceMode) : "channel",
    announceChannelId: clean(raw.announce_channel_id) || null,
    announceMessage: clean(raw.announce_message),
    announcePack: clean(raw.announce_pack) || "general",
    announcePackLabel: clean(raw.announce_pack_label),
    announcePackSize: Math.trunc(num(raw.announce_pack_size)),
    rankCardColor: clean(raw.rank_card_color).toLowerCase(),
    levelAnnounceMessages: overrideList(raw.level_announce_messages),
    doubleXp:
      dxp && (dxpState === "active" || dxpState === "scheduled" || dxpState === "ended")
        ? {
            state: dxpState,
            multiplier: num(dxp.multiplier),
            startTs: num(dxp.start_ts),
            endTs: num(dxp.end_ts),
            secondsRemaining: Math.trunc(num(dxp.seconds_remaining)),
            secondsUntilStart: Math.trunc(num(dxp.seconds_until_start)),
          }
        : null,
    messageXp: {
      min: Math.trunc(num(messageXp.min)) || 15,
      max: Math.trunc(num(messageXp.max)) || 25,
      cooldownSeconds: Math.trunc(num(messageXp.cooldown_seconds)) || 60,
    },
  };
}

/** Normalize a raw bot-command result into a snapshot (null = malformed). */
export function levelingSnapshotFromResult(result: unknown): LevelingSnapshot | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "storage_unavailable") return null;
  const settings = levelingSettingsFromBlock(result.settings);
  if (status === "ok" && !settings) return null;
  const leaderboard = (Array.isArray(result.leaderboard) ? result.leaderboard : [])
    .filter(isRecord)
    .map((row) => ({
      rank: Math.trunc(num(row.rank)),
      userId: clean(row.user_id),
      name: clean(row.name) || null,
      xp: Math.trunc(num(row.xp)),
      level: Math.trunc(num(row.level)),
      intoLevel: Math.trunc(num(row.into_level)),
      nextLevelXp: Math.trunc(num(row.next_level_xp)),
      progressPct: Math.min(100, Math.max(0, Math.trunc(num(row.progress_pct)))),
    }))
    .filter((row) => row.userId);
  const packs = (Array.isArray(result.packs) ? result.packs : [])
    .filter(isRecord)
    .map((row) => ({ key: clean(row.key), label: clean(row.label), size: Math.trunc(num(row.size)) }))
    .filter((row) => row.key);
  const rankCardColors = (Array.isArray(result.rank_card_colors) ? result.rank_card_colors : [])
    .filter(isRecord)
    .map((row) => ({ key: clean(row.key), label: clean(row.label), hex: clean(row.hex) }))
    .filter((row) => row.key);
  return {
    status,
    settings: settings as LevelingSettings,
    leaderboardAvailable: result.leaderboard_available === true,
    leaderboard,
    packs,
    rankCardColors,
  };
}

/** Normalize the read-back settings from a leveling_update_settings result. */
export function levelingApplyFromResult(result: unknown): {
  status: "ok" | "mismatch";
  applied: string[];
  mismatches: string[];
  settings: LevelingSettings | null;
} | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "mismatch") return null;
  return {
    status,
    applied: Array.isArray(result.applied) ? result.applied.map((item) => clean(item)).filter(Boolean) : [],
    mismatches: Array.isArray(result.mismatches)
      ? result.mismatches.map((item) => clean(item)).filter(Boolean)
      : [],
    settings: levelingSettingsFromBlock(result.settings),
  };
}

