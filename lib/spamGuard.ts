import { createServerSupabase } from "@/lib/supabase-server";

// SpamGuard settings live in their own table, `guild_security_settings` —
// NOT in guild_configs. The bot (stoney_verify/spam_guard.py) reads the row,
// normalizes it against the settings registry defaults/clamps, and upserts
// the full payload (on_conflict="guild_id") when saving. This module mirrors
// that exact row shape, defaults, and clamps so a dashboard save is
// indistinguishable from a bot save.

export const SPAM_MODES = ["log_only", "delete_only", "timeout", "quarantine", "kick", "ban"] as const;
export type SpamMode = (typeof SPAM_MODES)[number];

export type SpamGuardSettings = {
  enabled: boolean;
  mode: SpamMode;
  applyToVerifiedUsers: boolean;
  blockExternalInvitesOnly: boolean;
  allowServerInvites: boolean;
  windowSeconds: number;
  messageThreshold: number;
  duplicateThreshold: number;
  inviteThreshold: number;
  multiInviteImmediate: number;
  deleteHistory: number;
  timeoutMinutes: number;
  cooldownSeconds: number;
  quarantineRoleId: string;
  exemptRoleIds: string[];
  inviteAllowedRoleIds: string[];
  allowedChannelIds: string[];
  exemptUserIds: string[];
  allowedInviteCodes: string[];
  safeLinkDomains: string[];
  hasSavedRow: boolean;
};

export const SPAM_GUARD_DEFAULTS: SpamGuardSettings = {
  enabled: true,
  mode: "timeout",
  applyToVerifiedUsers: true,
  blockExternalInvitesOnly: true,
  allowServerInvites: true,
  windowSeconds: 12,
  messageThreshold: 5,
  duplicateThreshold: 3,
  inviteThreshold: 2,
  multiInviteImmediate: 2,
  deleteHistory: 8,
  timeoutMinutes: 30,
  cooldownSeconds: 20,
  quarantineRoleId: "",
  exemptRoleIds: [],
  inviteAllowedRoleIds: [],
  allowedChannelIds: [],
  exemptUserIds: [],
  allowedInviteCodes: [],
  safeLinkDomains: [],
  hasSavedRow: false,
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(text)) return true;
  if (["0", "false", "no", "n", "off"].includes(text)) return false;
  return fallback;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function asIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(item)).filter(Boolean);
}

function asCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(item)).filter(Boolean);
}

function pick(row: Record<string, unknown>, canonical: string, alias: string): unknown {
  // The registry reads aliases before the canonical key for SpamGuard rows.
  if (row[alias] !== undefined && row[alias] !== null) return row[alias];
  return row[canonical];
}

export function normalizeSpamGuardRow(row: Record<string, unknown> | null | undefined): SpamGuardSettings {
  if (!row || typeof row !== "object") return { ...SPAM_GUARD_DEFAULTS };
  const modeRaw = clean(pick(row, "spam_guard_mode", "spam_mode") ?? pick(row, "spam_guard_mode", "mode"));
  const mode = (SPAM_MODES as readonly string[]).includes(modeRaw) ? (modeRaw as SpamMode) : SPAM_GUARD_DEFAULTS.mode;
  return {
    enabled: asBool(pick(row, "spam_guard_enabled", "spam_blocker_enabled"), SPAM_GUARD_DEFAULTS.enabled),
    mode,
    applyToVerifiedUsers: asBool(pick(row, "spam_guard_apply_to_verified_users", "spam_apply_to_verified_users"), true),
    blockExternalInvitesOnly: asBool(pick(row, "spam_guard_block_external_invites_only", "spam_block_external_invites_only"), true),
    allowServerInvites: asBool(pick(row, "spam_guard_allow_server_invites", "spam_allow_server_invites"), true),
    windowSeconds: clampInt(pick(row, "spam_guard_window_seconds", "spam_window_seconds"), 12, 5, 60),
    messageThreshold: clampInt(pick(row, "spam_guard_message_threshold", "spam_message_threshold"), 5, 3, 20),
    duplicateThreshold: clampInt(pick(row, "spam_guard_duplicate_threshold", "spam_duplicate_threshold"), 3, 2, 12),
    inviteThreshold: clampInt(pick(row, "spam_guard_invite_threshold", "spam_invite_threshold"), 2, 1, 12),
    multiInviteImmediate: clampInt(pick(row, "spam_guard_multi_invite_immediate", "spam_multi_invite_immediate"), 2, 2, 8),
    deleteHistory: clampInt(pick(row, "spam_guard_delete_history", "spam_delete_history"), 8, 0, 100),
    timeoutMinutes: clampInt(pick(row, "spam_guard_timeout_minutes", "spam_timeout_minutes"), 30, 1, 1440),
    cooldownSeconds: clampInt(pick(row, "spam_guard_cooldown_seconds", "spam_cooldown_seconds"), 20, 5, 300),
    quarantineRoleId: clean(pick(row, "spam_guard_quarantine_role_id", "spam_quarantine_role_id")),
    exemptRoleIds: asIds(pick(row, "spam_guard_exempt_role_ids", "spam_exempt_role_ids")),
    inviteAllowedRoleIds: asIds(pick(row, "spam_guard_invite_allowed_role_ids", "spam_invite_allowed_role_ids")),
    allowedChannelIds: asIds(pick(row, "spam_guard_allowed_channel_ids", "spam_allowed_channel_ids")),
    exemptUserIds: asIds(pick(row, "spam_guard_exempt_user_ids", "spam_exempt_user_ids")),
    allowedInviteCodes: asCodes(pick(row, "spam_guard_allowed_invite_codes", "spam_allowed_invite_codes")),
    safeLinkDomains: asCodes(pick(row, "spam_guard_safe_link_domains", "spam_safe_link_domains")),
    hasSavedRow: true,
  };
}

export function spamGuardDbPayload(guildId: string, settings: SpamGuardSettings, actor: { id?: string | null; name?: string | null }) {
  // Byte-for-byte the payload shape of the bot's _settings_payload_for_db().
  return {
    guild_id: String(guildId),
    spam_blocker_enabled: Boolean(settings.enabled),
    spam_mode: String(settings.mode),
    spam_apply_to_verified_users: Boolean(settings.applyToVerifiedUsers),
    spam_block_external_invites_only: Boolean(settings.blockExternalInvitesOnly),
    spam_allow_server_invites: Boolean(settings.allowServerInvites),
    spam_window_seconds: Math.trunc(settings.windowSeconds),
    spam_message_threshold: Math.trunc(settings.messageThreshold),
    spam_duplicate_threshold: Math.trunc(settings.duplicateThreshold),
    spam_invite_threshold: Math.trunc(settings.inviteThreshold),
    spam_multi_invite_immediate: Math.trunc(settings.multiInviteImmediate),
    spam_delete_history: Math.trunc(settings.deleteHistory),
    spam_timeout_minutes: Math.trunc(settings.timeoutMinutes),
    spam_cooldown_seconds: Math.trunc(settings.cooldownSeconds),
    spam_quarantine_role_id: clean(settings.quarantineRoleId),
    spam_exempt_role_ids: [...settings.exemptRoleIds],
    spam_invite_allowed_role_ids: [...settings.inviteAllowedRoleIds],
    spam_allowed_channel_ids: [...settings.allowedChannelIds],
    spam_exempt_user_ids: [...settings.exemptUserIds],
    spam_allowed_invite_codes: [...settings.allowedInviteCodes],
    updated_at: new Date().toISOString(),
    updated_by: clean(actor?.id) || null,
    updated_by_name: clean(actor?.name) || null,
  };
}

export async function readSpamGuardSettings(guildId: string): Promise<SpamGuardSettings> {
  const supabase = createServerSupabase();
  try {
    const { data, error } = await supabase
      .from("guild_security_settings")
      .select("*")
      .eq("guild_id", String(guildId))
      .limit(1);
    if (error) return { ...SPAM_GUARD_DEFAULTS };
    const row = Array.isArray(data) ? data[0] : null;
    return normalizeSpamGuardRow((row as Record<string, unknown>) || null);
  } catch {
    return { ...SPAM_GUARD_DEFAULTS };
  }
}

export async function saveSpamGuardSettings(
  guildId: string,
  patch: Partial<SpamGuardSettings>,
  actor: { id?: string | null; name?: string | null }
): Promise<{ ok: boolean; settings: SpamGuardSettings; error: string | null }> {
  const current = await readSpamGuardSettings(guildId);
  const merged = normalizeSpamGuardRow({
    spam_blocker_enabled: patch.enabled ?? current.enabled,
    spam_mode: patch.mode ?? current.mode,
    spam_apply_to_verified_users: patch.applyToVerifiedUsers ?? current.applyToVerifiedUsers,
    spam_block_external_invites_only: patch.blockExternalInvitesOnly ?? current.blockExternalInvitesOnly,
    spam_allow_server_invites: patch.allowServerInvites ?? current.allowServerInvites,
    spam_window_seconds: patch.windowSeconds ?? current.windowSeconds,
    spam_message_threshold: patch.messageThreshold ?? current.messageThreshold,
    spam_duplicate_threshold: patch.duplicateThreshold ?? current.duplicateThreshold,
    spam_invite_threshold: patch.inviteThreshold ?? current.inviteThreshold,
    spam_multi_invite_immediate: patch.multiInviteImmediate ?? current.multiInviteImmediate,
    spam_delete_history: patch.deleteHistory ?? current.deleteHistory,
    spam_timeout_minutes: patch.timeoutMinutes ?? current.timeoutMinutes,
    spam_cooldown_seconds: patch.cooldownSeconds ?? current.cooldownSeconds,
    spam_quarantine_role_id: patch.quarantineRoleId ?? current.quarantineRoleId,
    spam_exempt_role_ids: patch.exemptRoleIds ?? current.exemptRoleIds,
    spam_invite_allowed_role_ids: patch.inviteAllowedRoleIds ?? current.inviteAllowedRoleIds,
    spam_allowed_channel_ids: patch.allowedChannelIds ?? current.allowedChannelIds,
    spam_exempt_user_ids: patch.exemptUserIds ?? current.exemptUserIds,
    spam_allowed_invite_codes: patch.allowedInviteCodes ?? current.allowedInviteCodes,
    spam_safe_link_domains: patch.safeLinkDomains ?? current.safeLinkDomains,
  });
  const supabase = createServerSupabase();
  try {
    const { error } = await supabase
      .from("guild_security_settings")
      .upsert(spamGuardDbPayload(guildId, merged, actor), { onConflict: "guild_id" });
    if (error) return { ok: false, settings: current, error: String(error.message || "SpamGuard save failed") };
  } catch (err) {
    return { ok: false, settings: current, error: err instanceof Error ? err.message : "SpamGuard save failed" };
  }
  // Read back and confirm, mirroring the bot's own readback confirmation.
  const confirmed = await readSpamGuardSettings(guildId);
  const matches = confirmed.enabled === merged.enabled && confirmed.mode === merged.mode;
  return { ok: matches, settings: confirmed, error: matches ? null : "Saved, but the read-back did not match — check the bot connection." };
}
