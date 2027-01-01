// Giveaway snapshot / action types + normalization for the revamped
// Engagement → Giveaways tab (Slice 5). Giveaways and entries live in
// the bot's own Postgres (dank_giveaways / dank_giveaway_entries), so
// reads and actions go through the bot-command queue like Analytics
// (Slice 3) and Leveling (Slice 4): `giveaways_snapshot`,
// `giveaway_end_early`, `giveaway_reroll`, `giveaway_create`.
//
// There is NO guild-level giveaway settings object in the bot — every
// rule (required role, bonus entries, ignored roles, minimum level,
// winner role, winner DM) is a per-giveaway field set at creation —
// so this tab manages giveaways, not phantom settings. End-early and
// reroll run the same giveaway_runtime functions the Discord panel's
// buttons run, and every action result carries the giveaway re-read
// by the bot after the action. See app/api/dashboard/giveaways/route.ts.

export type GiveawayStatus = "active" | "scheduled" | "ended";

export type GiveawayWinner = { userId: string; name: string | null };

export type GiveawayEdit = { editorId: string; editedAt: string; changes: string[] };

export type Giveaway = {
  giveawayId: string;
  channelId: string;
  channelName: string | null;
  messageId: string;
  hostId: string;
  hostName: string | null;
  prize: string;
  winnerCount: number;
  requiredRoleId: string | null;
  ignoredRoleIds: string[];
  bonusEntries: { roleId: string; bonus: number }[];
  winnerRoleId: string | null;
  dmWinners: boolean;
  minLevel: number;
  status: GiveawayStatus;
  entries: number;
  winners: GiveawayWinner[];
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string | null;
  endedAt: string | null;
  editHistory: GiveawayEdit[];
};

export type GiveawaysSnapshot = {
  status: "ok" | "storage_unavailable";
  active: Giveaway[];
  scheduled: Giveaway[];
  ended: Giveaway[];
};

export type GiveawayActionStatus =
  | "ok"
  | "not_found"
  | "not_active"
  | "not_ended"
  | "no_entries"
  | "unavailable"
  | "storage_unavailable"
  | "invalid"
  | "post_failed";

export type GiveawayActionResult = {
  status: GiveawayActionStatus;
  giveaway: Giveaway | null;
  posted?: boolean;
  verified?: boolean;
  error?: string;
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

function idOrNull(value: unknown): string | null {
  const text = clean(value);
  return text && text !== "0" ? text : null;
}

function idList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(item)).filter((item) => /^\d+$/.test(item));
}

/** Normalize one bot giveaway block (snapshot row or action read-back). */
export function giveawayFromBlock(raw: unknown): Giveaway | null {
  if (!isRecord(raw)) return null;
  const status = clean(raw.status);
  if (status !== "active" && status !== "scheduled" && status !== "ended") return null;
  const bonusEntries = isRecord(raw.bonus_entries)
    ? Object.entries(raw.bonus_entries)
        .map(([roleId, bonus]) => ({ roleId: clean(roleId), bonus: Math.trunc(num(bonus)) }))
        .filter((row) => /^\d+$/.test(row.roleId) && row.bonus > 0)
        .sort((a, b) => (a.roleId < b.roleId ? -1 : 1))
    : [];
  const winners = (Array.isArray(raw.winners) ? raw.winners : [])
    .filter(isRecord)
    .map((row) => ({ userId: clean(row.user_id), name: clean(row.name) || null }))
    .filter((row) => row.userId);
  const editHistory = (Array.isArray(raw.edit_history) ? raw.edit_history : [])
    .filter(isRecord)
    .map((row) => ({
      editorId: clean(row.editor_id),
      editedAt: clean(row.edited_at),
      changes: Array.isArray(row.changes) ? row.changes.map((c) => clean(c)).filter(Boolean) : [],
    }))
    .filter((row) => row.changes.length);
  return {
    giveawayId: clean(raw.giveaway_id),
    channelId: clean(raw.channel_id),
    channelName: clean(raw.channel_name) || null,
    messageId: clean(raw.message_id),
    hostId: clean(raw.host_id),
    hostName: clean(raw.host_name) || null,
    prize: clean(raw.prize),
    winnerCount: Math.trunc(num(raw.winner_count)),
    requiredRoleId: idOrNull(raw.required_role_id),
    ignoredRoleIds: idList(raw.ignored_role_ids),
    bonusEntries,
    winnerRoleId: idOrNull(raw.winner_role_id),
    dmWinners: raw.dm_winners !== false,
    minLevel: Math.trunc(num(raw.min_level)),
    status,
    entries: Math.trunc(num(raw.entries)),
    winners,
    startsAt: clean(raw.starts_at) || null,
    endsAt: clean(raw.ends_at) || null,
    createdAt: clean(raw.created_at) || null,
    endedAt: clean(raw.ended_at) || null,
    editHistory,
  };
}

function giveawayList(value: unknown): Giveaway[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => giveawayFromBlock(row)).filter((row): row is Giveaway => row !== null);
}

/** Normalize a raw bot-command result into a snapshot (null = malformed). */
export function giveawaysSnapshotFromResult(result: unknown): GiveawaysSnapshot | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "storage_unavailable") return null;
  return {
    status,
    active: giveawayList(result.active),
    scheduled: giveawayList(result.scheduled),
    ended: giveawayList(result.ended),
  };
}

const ACTION_STATUSES: readonly string[] = [
  "ok",
  "not_found",
  "not_active",
  "not_ended",
  "no_entries",
  "unavailable",
  "storage_unavailable",
  "invalid",
  "post_failed",
];

/** Normalize an end-early / reroll / create bot-command result. */
export function giveawayActionFromResult(result: unknown): GiveawayActionResult | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (!ACTION_STATUSES.includes(status)) return null;
  return {
    status: status as GiveawayActionStatus,
    giveaway: giveawayFromBlock(result.giveaway),
    posted: typeof result.posted === "boolean" ? result.posted : undefined,
    verified: typeof result.verified === "boolean" ? result.verified : undefined,
    error: clean(result.error) || undefined,
  };
}
