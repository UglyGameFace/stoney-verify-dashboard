// Starboard snapshot types + normalization for the revamped
// Engagement → Starboard tab (Slice 5). The data path mirrors
// Leveling (Slice 4): starboard settings live in the bot's guild
// config (starboard_settings_v1) and the post stats in the bot's own
// Postgres (dank_starboard_posts) — neither is readable from this
// dashboard's Supabase project. The page queues `starboard_snapshot`
// / `starboard_update_settings` bot_commands; the bot parses and
// writes through the starboard service's own code and, for writes,
// re-reads the config and verifies every patched field before the
// dashboard may say "saved". See app/api/dashboard/starboard/route.ts.
//
// Two bot rules are NOT settings and never appear as editors: the
// author's own reaction never counts toward the threshold, and the
// ignore list covers channels only (the service has no ignored
// roles). The bot stores no message text, so top posts are author +
// channel + count + jump link — never an invented title.

export type StarboardSettings = {
  enabled: boolean;
  channelId: string | null;
  emoji: string;
  threshold: number;
  ignoredChannelIds: string[];
  deleteBelowThreshold: boolean;
};

export type StarboardTopPost = {
  originalMessageId: string;
  originalChannelId: string;
  channelName: string | null;
  starboardMessageId: string;
  starCount: number;
  authorId: string;
  authorName: string | null;
  jumpUrl: string | null;
  boardUrl: string | null;
};

export type StarboardTopMember = {
  authorId: string;
  name: string | null;
  posts: number;
  stars: number;
};

export type StarboardSnapshot = {
  status: "ok" | "storage_unavailable";
  settings: StarboardSettings;
  statsAvailable: boolean;
  topPosts: StarboardTopPost[];
  topMembers: StarboardTopMember[];
};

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

/** Normalize a bot settings block (snapshot or write read-back). */
export function starboardSettingsFromBlock(raw: unknown): StarboardSettings | null {
  if (!isRecord(raw)) return null;
  const channelId = clean(raw.channel_id);
  return {
    enabled: raw.enabled === true,
    channelId: channelId && channelId !== "0" ? channelId : null,
    emoji: clean(raw.emoji) || "⭐",
    threshold: Math.trunc(num(raw.threshold)) || 3,
    ignoredChannelIds: idList(raw.ignored_channel_ids),
    deleteBelowThreshold: raw.delete_below_threshold === true,
  };
}

/** Normalize a raw bot-command result into a snapshot (null = malformed). */
export function starboardSnapshotFromResult(result: unknown): StarboardSnapshot | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "storage_unavailable") return null;
  const settings = starboardSettingsFromBlock(result.settings);
  if (status === "ok" && !settings) return null;
  const topPosts = (Array.isArray(result.top_posts) ? result.top_posts : [])
    .filter(isRecord)
    .map((row) => ({
      originalMessageId: clean(row.original_message_id),
      originalChannelId: clean(row.original_channel_id),
      channelName: clean(row.channel_name) || null,
      starboardMessageId: clean(row.starboard_message_id),
      starCount: Math.trunc(num(row.star_count)),
      authorId: clean(row.author_id),
      authorName: clean(row.author_name) || null,
      jumpUrl: clean(row.jump_url) || null,
      boardUrl: clean(row.board_url) || null,
    }))
    .filter((row) => row.originalMessageId);
  const topMembers = (Array.isArray(result.top_members) ? result.top_members : [])
    .filter(isRecord)
    .map((row) => ({
      authorId: clean(row.author_id),
      name: clean(row.name) || null,
      posts: Math.trunc(num(row.posts)),
      stars: Math.trunc(num(row.stars)),
    }))
    .filter((row) => row.authorId);
  return {
    status,
    settings: settings as StarboardSettings,
    statsAvailable: result.stats_available === true,
    topPosts,
    topMembers,
  };
}

/** Normalize the read-back settings from a starboard_update_settings result. */
export function starboardApplyFromResult(result: unknown): {
  status: "ok" | "mismatch";
  applied: string[];
  mismatches: string[];
  settings: StarboardSettings | null;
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
    settings: starboardSettingsFromBlock(result.settings),
  };
}
