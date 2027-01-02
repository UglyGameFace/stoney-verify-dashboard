import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type BotCommandAction =
  | "create_ticket"
  | "close_ticket"
  | "delete_ticket"
  | "reopen_ticket"
  | "assign_ticket"
  | "sync_members"
  | "reconcile_departed_members"
  | "sync_role_members"
  | "sync_active_tickets"
  | "sync_single_ticket"
  | "portal_ticket_reply"
  | "panic_engage"
  | "panic_lift"
  | "raid_engage"
  | "raid_lift"
  | "quarantine_restore"
  | "quarantine_list"
  | "analytics_snapshot"
  | "leveling_snapshot"
  | "leveling_update_settings"
  | "server_settings_snapshot"
  | "server_settings_update"
  | "economy_snapshot"
  | "economy_update_settings"
  | "starboard_snapshot"
  | "starboard_update_settings"
  | "giveaways_snapshot"
  | "giveaway_end_early"
  | "giveaway_reroll"
  | "giveaway_create"
  | "verification_snapshot"
  | "verification_update_settings"
  | "verification_decide"
  | "backups_snapshot"
  | "backups_update_schedule"
  | "backup_create"
  | "backup_restore_plan"
  | "backup_restore_execute"
  | "backup_set_pinned"
  | "backup_delete"
  | "members_snapshot"
  | "member_detail"
  | "embed_library_snapshot"
  | "embed_save_draft"
  | "embed_delete_draft"
  | "embed_save_template"
  | "embed_save_theme"
  | "embed_save_media"
  | "embed_delete_item"
  | "embed_publish";

export type BotCommandRow = {
  id: string;
  guild_id: string;
  action: BotCommandAction;
  payload: Record<string, Json>;
  status: "pending" | "processing" | "completed" | "failed";
  result: Record<string, Json>;
  error: string | null;
  requested_by: string | null;
  created_at: string;
  picked_up_at: string | null;
  completed_at: string | null;
};

let supabase: SupabaseClient | null = null;

function requireEnv(name: string, value: string | undefined): string {
  const out = (value || "").trim();
  if (!out) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return out;
}

function normalizeString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value).trim();
  return "";
}

function normalizeNullable(value: unknown): string | null {
  const out = normalizeString(value);
  return out || null;
}

function normalizeBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(text)) return true;
  if (["0", "false", "no", "n", "off"].includes(text)) return false;
  return fallback;
}

function normalizeStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const cleaned = value.map((item) => normalizeString(item)).filter(Boolean);
  return cleaned.length ? cleaned : null;
}

function getDefaultGuildId(): string {
  return requireEnv(
    "DISCORD_GUILD_ID or GUILD_ID or NEXT_PUBLIC_DISCORD_GUILD_ID",
    process.env.DISCORD_GUILD_ID ||
      process.env.GUILD_ID ||
      process.env.NEXT_PUBLIC_DISCORD_GUILD_ID
  );
}

function resolveGuildId(guildId?: string | null): string {
  const selected = normalizeString(guildId);
  return selected || getDefaultGuildId();
}

function getSupabase(): SupabaseClient {
  if (supabase) return supabase;

  const url = requireEnv(
    "NEXT_PUBLIC_SUPABASE_URL or SUPABASE_URL",
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  );

  const serviceRoleKey = requireEnv(
    "SUPABASE_SERVICE_ROLE",
    process.env.SUPABASE_SERVICE_ROLE ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY
  );

  supabase = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return supabase;
}

async function insertCommand(
  action: BotCommandAction,
  payload: Record<string, Json>,
  requestedBy?: string | null,
  guildId?: string | null,
  commandId?: string
): Promise<BotCommandRow> {
  const sb = getSupabase();
  const resolvedGuildId = resolveGuildId(guildId);

  const { data, error } = await sb
    .from("bot_commands")
    .insert({
      ...(commandId ? { id: commandId } : {}),
      guild_id: resolvedGuildId,
      action,
      payload,
      requested_by: normalizeNullable(requestedBy),
    })
    .select("*")
    .single();

  if (error?.code === "23505" && commandId) {
    // The same close attempt may be submitted concurrently from multiple
    // browser sessions. The DB primary key is the arbitration point.
    const existing = await getBotCommand(commandId);
    if (existing && existing.guild_id === resolvedGuildId && existing.action === action &&
        existing.payload.channel_id === payload.channel_id) return existing;
  }
  if (error || !data) {
    throw new Error(error?.message || "Failed to insert bot command");
  }

  return data as BotCommandRow;
}

export async function queueCreateTicket(input: {
  guildId?: string | null;
  userId: string;
  category?: string;
  priority?: string;
  openingMessage?: string;
  ghost?: boolean;
  allowDuplicate?: boolean;
  requestedBy?: string | null;
  parentCategoryId?: string | null;
  staffRoleIds?: string[] | null;
  entryMethod?: string | null;
  verificationSource?: string | null;
  sourceTicketId?: string | null;
  verificationTicketId?: string | null;
  invitedBy?: string | null;
  invitedByName?: string | null;
  inviteCode?: string | null;
  vouchedBy?: string | null;
  vouchedByName?: string | null;
  approvedBy?: string | null;
  approvedByName?: string | null;
  entryReason?: string | null;
  approvalReason?: string | null;
}) {
  const userId = normalizeString(input.userId);
  if (!userId) throw new Error("Missing userId");

  return insertCommand(
    "create_ticket",
    {
      user_id: userId,
      category: normalizeString(input.category) || "support",
      priority: normalizeString(input.priority) || "medium",
      opening_message: normalizeString(input.openingMessage),
      ghost: normalizeBoolean(input.ghost, false),
      allow_duplicate: normalizeBoolean(input.allowDuplicate, false),
      parent_category_id: normalizeNullable(input.parentCategoryId),
      staff_role_ids: normalizeStringArray(input.staffRoleIds),
      entry_method: normalizeNullable(input.entryMethod),
      verification_source: normalizeNullable(input.verificationSource),
      source_ticket_id: normalizeNullable(input.sourceTicketId),
      verification_ticket_id: normalizeNullable(input.verificationTicketId),
      invited_by: normalizeNullable(input.invitedBy),
      invited_by_name: normalizeNullable(input.invitedByName),
      invite_code: normalizeNullable(input.inviteCode),
      vouched_by: normalizeNullable(input.vouchedBy),
      vouched_by_name: normalizeNullable(input.vouchedByName),
      approved_by: normalizeNullable(input.approvedBy),
      approved_by_name: normalizeNullable(input.approvedByName),
      entry_reason: normalizeNullable(input.entryReason),
      approval_reason: normalizeNullable(input.approvalReason),
    },
    input.requestedBy,
    input.guildId
  );
}

export async function queueCloseTicket(input: {
  guildId?: string | null;
  channelId: string;
  reason?: string;
  staffId?: string | null;
  requestedBy?: string | null;
  commandId?: string;
}) {
  const channelId = normalizeString(input.channelId);
  if (!channelId) throw new Error("Missing channelId");

  return insertCommand(
    "close_ticket",
    {
      channel_id: channelId,
      reason: normalizeString(input.reason) || "Resolved",
      staff_id: normalizeNullable(input.staffId),
    },
    input.requestedBy,
    input.guildId,
    input.commandId
  );
}

export async function queueDeleteTicket(input: {
  guildId?: string | null;
  channelId: string;
  ghost?: boolean;
  forceTranscript?: boolean;
  reason?: string;
  staffId?: string | null;
  requestedBy?: string | null;
}) {
  const channelId = normalizeString(input.channelId);
  if (!channelId) throw new Error("Missing channelId");

  return insertCommand(
    "delete_ticket",
    {
      channel_id: channelId,
      ghost: normalizeBoolean(input.ghost, false),
      force_transcript: normalizeBoolean(input.forceTranscript, false),
      reason: normalizeString(input.reason) || "Deleted from dashboard",
      staff_id: normalizeNullable(input.staffId),
    },
    input.requestedBy,
    input.guildId
  );
}

export async function queueReopenTicket(input: {
  guildId?: string | null;
  channelId: string;
  requestedBy?: string | null;
}) {
  const channelId = normalizeString(input.channelId);
  if (!channelId) throw new Error("Missing channelId");

  return insertCommand(
    "reopen_ticket",
    { channel_id: channelId },
    input.requestedBy,
    input.guildId
  );
}

export async function queueAssignTicket(input: {
  guildId?: string | null;
  channelId: string;
  staffId: string;
  requestedBy?: string | null;
}) {
  const channelId = normalizeString(input.channelId);
  const staffId = normalizeString(input.staffId);
  if (!channelId) throw new Error("Missing channelId");
  if (!staffId) throw new Error("Missing staffId");

  return insertCommand(
    "assign_ticket",
    {
      channel_id: channelId,
      staff_id: staffId,
    },
    input.requestedBy,
    input.guildId
  );
}

export async function queueSyncMembers(input?: {
  guildId?: string | null;
  requestedBy?: string | null;
}) {
  return insertCommand("sync_members", {}, input?.requestedBy, input?.guildId);
}

export async function queueReconcileDepartedMembers(input?: {
  guildId?: string | null;
  requestedBy?: string | null;
}) {
  return insertCommand("reconcile_departed_members", {}, input?.requestedBy, input?.guildId);
}

export async function queueSyncRoleMembers(input: {
  guildId?: string | null;
  roleId: string;
  requestedBy?: string | null;
}) {
  const roleId = normalizeString(input.roleId);
  if (!roleId) throw new Error("Missing roleId");

  return insertCommand(
    "sync_role_members",
    { role_id: roleId },
    input.requestedBy,
    input.guildId
  );
}

export async function queueSyncActiveTickets(input?: {
  guildId?: string | null;
  requestedBy?: string | null;
  includeClosedVisibleChannels?: boolean;
  dryRun?: boolean;
}) {
  return insertCommand(
    "sync_active_tickets",
    {
      include_closed_visible_channels: normalizeBoolean(input?.includeClosedVisibleChannels, true),
      dry_run: normalizeBoolean(input?.dryRun, false),
    },
    input?.requestedBy,
    input?.guildId
  );
}

export async function queueSyncSingleTicket(input: {
  guildId?: string | null;
  channelId: string;
  requestedBy?: string | null;
  dryRun?: boolean;
}) {
  const channelId = normalizeString(input.channelId);
  if (!channelId) throw new Error("Missing channelId");

  return insertCommand(
    "sync_single_ticket",
    {
      channel_id: channelId,
      dry_run: normalizeBoolean(input?.dryRun, false),
    },
    input.requestedBy,
    input.guildId
  );
}

export async function queuePortalTicketReply(input: {
  guildId?: string | null;
  ticketId: string;
  channelId: string;
  userId: string;
  username?: string | null;
  content: string;
  messageId?: string | null;
  requestedBy?: string | null;
}) {
  const ticketId = normalizeString(input.ticketId);
  const channelId = normalizeString(input.channelId);
  const userId = normalizeString(input.userId);
  const content = normalizeString(input.content);
  if (!ticketId) throw new Error("Missing ticketId");
  if (!channelId) throw new Error("Missing channelId");
  if (!userId) throw new Error("Missing userId");
  if (!content) throw new Error("Missing content");

  return insertCommand(
    "portal_ticket_reply",
    {
      ticket_id: ticketId,
      channel_id: channelId,
      user_id: userId,
      username: normalizeNullable(input.username),
      content,
      message_id: normalizeNullable(input.messageId),
    },
    input.requestedBy ?? userId,
    input.guildId
  );
}

// Protection commands (revamp Slice 2). The bot's command worker runs
// its own panic/raid/quarantine functions for these — the dashboard
// never writes panic or raid state directly.
export async function queuePanicEngage(input: {
  guildId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
}) {
  return insertCommand(
    "panic_engage",
    { actor_name: normalizeNullable(input.actorName) },
    input.actorId,
    input.guildId
  );
}

export async function queuePanicLift(input: {
  guildId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
}) {
  return insertCommand(
    "panic_lift",
    { actor_name: normalizeNullable(input.actorName) },
    input.actorId,
    input.guildId
  );
}

export async function queueRaidEngage(input: {
  guildId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
}) {
  return insertCommand(
    "raid_engage",
    { actor_name: normalizeNullable(input.actorName) },
    input.actorId,
    input.guildId
  );
}

export async function queueRaidLift(input: {
  guildId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
}) {
  return insertCommand("raid_lift", { actor_name: normalizeNullable(input.actorName) }, input.actorId, input.guildId);
}

export async function queueQuarantineRestore(input: {
  guildId?: string | null;
  userId: string;
  requestedBy?: string | null;
}) {
  const userId = normalizeString(input.userId);
  if (!userId) throw new Error("Missing userId");
  return insertCommand("quarantine_restore", { user_id: userId }, input.requestedBy, input.guildId);
}

export async function queueQuarantineList(input: {
  guildId?: string | null;
  requestedBy?: string | null;
}) {
  return insertCommand("quarantine_list", {}, input.requestedBy, input.guildId);
}

// Analytics snapshot (revamp Slice 3). Read-only: the bot builds the
// window's aggregates snapshot from its own Postgres and returns it as
// the command result — the dashboard never reads dank_analytics_*
// directly (it can't; different database).
export async function queueAnalyticsSnapshot(input: {
  guildId?: string | null;
  days: number;
  requestedBy?: string | null;
}) {
  const days = [7, 30, 90, 365].includes(input.days) ? input.days : 30;
  return insertCommand("analytics_snapshot", { days }, input.requestedBy, input.guildId);
}

// Leveling (revamp Slice 4). Settings live in the bot's guild config
// (leveling_settings_v1) and XP rows in the bot's Postgres, so reads
// and writes both go through the bot: the snapshot returns parsed
// settings + leaderboard, and the update merges the patch through the
// leveling service's own parser, writes via the guild-config path,
// then reads back and verifies every patched field — the result's
// status is "ok" only when the read-back matches.
export async function queueLevelingSnapshot(input: {
  guildId?: string | null;
  limit?: number;
  requestedBy?: string | null;
}) {
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit || 10)));
  return insertCommand("leveling_snapshot", { limit }, input.requestedBy, input.guildId);
}

export async function queueLevelingUpdateSettings(input: {
  guildId?: string | null;
  settings: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("leveling_update_settings", { settings: input.settings }, input.requestedBy, input.guildId);
}

// Economy. Settings live in the bot's guild config
// (economy_settings_v1) and balances in the bot's Postgres, so reads
// and writes both go through the bot: the snapshot returns parsed
// settings + totals + richest members, and the update merges the
// patch through the economy service's own parser, writes via the
// guild-config path, then reads back and verifies every patched
// field — the result's status is "ok" only when the read-back matches.
export async function queueEconomySnapshot(input: {
  guildId?: string | null;
  limit?: number;
  requestedBy?: string | null;
}) {
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit || 10)));
  return insertCommand("economy_snapshot", { limit }, input.requestedBy, input.guildId);
}

export async function queueEconomyUpdateSettings(input: {
  guildId?: string | null;
  settings: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("economy_update_settings", { settings: input.settings }, input.requestedBy, input.guildId);
}

// Server basics (Server Settings page). The staff role and modlog
// channel are top-level keys in the bot's guild config, so reads and
// writes go through the bot: the snapshot returns the current ids
// with names resolved in-guild, and the update validates the ids
// against the guild, writes via the guild-config path, then reads
// back and verifies every patched field.
export async function queueServerSettingsSnapshot(input: {
  guildId?: string | null;
  requestedBy?: string | null;
}) {
  return insertCommand("server_settings_snapshot", {}, input.requestedBy, input.guildId);
}

export async function queueServerSettingsUpdate(input: {
  guildId?: string | null;
  settings: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("server_settings_update", { settings: input.settings }, input.requestedBy, input.guildId);
}

// Starboard (revamp Slice 5). Settings live in the bot's guild config
// (starboard_settings_v1) and the post stats in the bot's Postgres, so
// reads and writes both go through the bot: the snapshot returns
// parsed settings + top posts/members, and the update merges the
// patch through the starboard service's own parser, writes via the
// guild-config path, then reads back and verifies every patched
// field — the result's status is "ok" only when the read-back matches.
export async function queueStarboardSnapshot(input: {
  guildId?: string | null;
  limit?: number;
  requestedBy?: string | null;
}) {
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit || 10)));
  return insertCommand("starboard_snapshot", { limit }, input.requestedBy, input.guildId);
}

export async function queueStarboardUpdateSettings(input: {
  guildId?: string | null;
  settings: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("starboard_update_settings", { settings: input.settings }, input.requestedBy, input.guildId);
}

// Giveaways (revamp Slice 5). Giveaways live entirely in the bot's
// Postgres and there is no guild-level giveaway settings object —
// every rule is per-giveaway — so the dashboard lists and manages
// them: snapshot, end-early and reroll (the same giveaway_runtime
// functions the Discord panel buttons call, result re-read after the
// action), and create (fully parameterized through the queue).
export async function queueGiveawaysSnapshot(input: {
  guildId?: string | null;
  limit?: number;
  requestedBy?: string | null;
}) {
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit || 10)));
  return insertCommand("giveaways_snapshot", { limit }, input.requestedBy, input.guildId);
}

export async function queueGiveawayEndEarly(input: {
  guildId?: string | null;
  giveawayId: string;
  requestedBy?: string | null;
}) {
  const giveawayId = normalizeString(input.giveawayId);
  if (!giveawayId) throw new Error("Missing giveawayId");
  return insertCommand("giveaway_end_early", { giveaway_id: giveawayId }, input.requestedBy, input.guildId);
}

export async function queueGiveawayReroll(input: {
  guildId?: string | null;
  giveawayId: string;
  requestedBy?: string | null;
}) {
  const giveawayId = normalizeString(input.giveawayId);
  if (!giveawayId) throw new Error("Missing giveawayId");
  return insertCommand("giveaway_reroll", { giveaway_id: giveawayId }, input.requestedBy, input.guildId);
}

export async function queueGiveawayCreate(input: {
  guildId?: string | null;
  params: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("giveaway_create", { params: input.params }, input.requestedBy, input.guildId);
}

// Verification (revamp Slice 6). Config lived only in the Discord
// setup panels; the page now reads and writes it through the bot:
// the snapshot derives config through the bot's own policy modules
// (service state, effective mode, ID allowlist, join gate) plus the
// pending staff-review queue and month counts; the update runs the
// bot's own savers/parsers and verifies every patched field on
// read-back; a staff decision calls the same service functions the
// Discord staff panel calls, with the token resolved bot-side (it
// never reaches the dashboard).
export async function queueVerificationSnapshot(input: {
  guildId?: string | null;
  limit?: number;
  requestedBy?: string | null;
}) {
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit || 10)));
  return insertCommand("verification_snapshot", { limit }, input.requestedBy, input.guildId);
}

export async function queueVerificationUpdateSettings(input: {
  guildId?: string | null;
  settings: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("verification_update_settings", { settings: input.settings }, input.requestedBy, input.guildId);
}

export async function queueVerificationDecide(input: {
  guildId?: string | null;
  userId: string;
  decision: "approve" | "deny";
  requestedBy?: string | null;
}) {
  const userId = normalizeString(input.userId);
  if (!userId) throw new Error("Missing userId");
  return insertCommand(
    "verification_decide",
    { user_id: userId, decision: input.decision },
    input.requestedBy,
    input.guildId
  );
}

// Backups (revamp Slice 6). Snapshots live in the bot's Postgres and
// the schedule in its guild config; restores are plan-first — the
// plan command is a dry run that changes nothing, and execute
// rebuilds the plan bot-side and runs the restore engine's own
// apply (preflight + pre-restore safety backup included). Deletes
// run only when delete_confirmed arrives — the engine's own rule.
export async function queueBackupsSnapshot(input: {
  guildId?: string | null;
  limit?: number;
  requestedBy?: string | null;
}) {
  const limit = Math.min(25, Math.max(1, Math.trunc(input.limit || 10)));
  return insertCommand("backups_snapshot", { limit }, input.requestedBy, input.guildId);
}

export async function queueBackupsUpdateSchedule(input: {
  guildId?: string | null;
  schedule: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand("backups_update_schedule", { schedule: input.schedule }, input.requestedBy, input.guildId);
}

export async function queueBackupCreate(input: {
  guildId?: string | null;
  requestedBy?: string | null;
}) {
  return insertCommand("backup_create", {}, input.requestedBy, input.guildId);
}

export async function queueBackupRestorePlan(input: {
  guildId?: string | null;
  backupId: number;
  requestedBy?: string | null;
}) {
  if (!input.backupId) throw new Error("Missing backupId");
  return insertCommand("backup_restore_plan", { backup_id: input.backupId }, input.requestedBy, input.guildId);
}

export async function queueBackupRestoreExecute(input: {
  guildId?: string | null;
  backupId: number;
  deleteConfirmed?: boolean;
  requestedBy?: string | null;
}) {
  if (!input.backupId) throw new Error("Missing backupId");
  return insertCommand(
    "backup_restore_execute",
    { backup_id: input.backupId, delete_confirmed: input.deleteConfirmed === true },
    input.requestedBy,
    input.guildId
  );
}

export async function queueBackupSetPinned(input: {
  guildId?: string | null;
  backupId: number;
  pinned: boolean;
  requestedBy?: string | null;
}) {
  if (!input.backupId) throw new Error("Missing backupId");
  return insertCommand(
    "backup_set_pinned",
    { backup_id: input.backupId, pinned: input.pinned === true },
    input.requestedBy,
    input.guildId
  );
}

export async function queueBackupDelete(input: {
  guildId?: string | null;
  backupId: number;
  requestedBy?: string | null;
}) {
  if (!input.backupId) throw new Error("Missing backupId");
  return insertCommand("backup_delete", { backup_id: input.backupId }, input.requestedBy, input.guildId);
}

// Members (revamp Slice 7). The roster lives in the bot's member
// cache and the enrichment stores (leveling Postgres, quarantine
// Postgres, warns) are split across databases the dashboard cannot
// join, so both reads go through the bot: the snapshot returns one
// page of the roster with search / filters / pagination already
// applied bot-side, and the detail assembles one member's picture
// from the earlier slices' own stores. Read-only — the page's one
// write (quarantine restore) reuses Slice 2's queueQuarantineRestore.
export async function queueMembersSnapshot(input: {
  guildId?: string | null;
  search?: string | null;
  filter?: string | null;
  roleId?: string | null;
  page?: number;
  pageSize?: number;
  requestedBy?: string | null;
}) {
  const page = Math.max(1, Math.trunc(input.page || 1));
  const pageSize = Math.min(100, Math.max(10, Math.trunc(input.pageSize || 25)));
  return insertCommand(
    "members_snapshot",
    {
      search: normalizeString(input.search),
      filter: normalizeString(input.filter) || "all",
      role_id: normalizeNullable(input.roleId),
      page,
      page_size: pageSize,
    },
    input.requestedBy,
    input.guildId
  );
}

export async function queueMemberDetail(input: {
  guildId?: string | null;
  userId: string;
  requestedBy?: string | null;
}) {
  const userId = normalizeString(input.userId);
  if (!userId) throw new Error("Missing userId");
  return insertCommand("member_detail", { user_id: userId }, input.requestedBy, input.guildId);
}

export async function getBotCommand(commandId: string): Promise<BotCommandRow | null> {
  const id = normalizeString(commandId);
  if (!id) throw new Error("Missing commandId");

  const sb = getSupabase();
  const { data, error } = await sb.from("bot_commands").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as BotCommandRow | null) || null;
}

// Embed Studio editor. The Studio library lives behind the bot's own
// storage helpers (legacy guild-config CAS or the v2 store), so the
// editor queues bot commands and the bot validates through
// embed_studio_core, writes through the Studio's own save path, and
// verifies every write on re-read before the page may call it saved.
export async function queueEmbedCommand(input: {
  guildId?: string | null;
  action: Extract<
    BotCommandAction,
    | "embed_library_snapshot"
    | "embed_save_draft"
    | "embed_delete_draft"
    | "embed_save_template"
    | "embed_save_theme"
    | "embed_save_media"
    | "embed_delete_item"
    | "embed_publish"
  >;
  payload?: Record<string, Json>;
  requestedBy?: string | null;
}) {
  return insertCommand(input.action, input.payload || {}, input.requestedBy, input.guildId);
}
