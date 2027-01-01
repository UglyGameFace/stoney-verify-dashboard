import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { getBotCommand, queueLevelingSnapshot, queueLevelingUpdateSettings } from "@/lib/botCommands";
import {
  ANNOUNCE_MODES,
  levelingApplyFromResult,
  levelingSnapshotFromResult,
} from "@/lib/levelingLive";
import { listGuildLevelingChannels, listGuildLevelingRoles } from "@/lib/levelingOptions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Leveling for the selected server (revamp Slice 4).
//
// Settings live in the bot's guild config (leveling_settings_v1) and
// XP rows in the bot's own Postgres — neither is this dashboard's
// Supabase data — so both handlers go through the bot-command queue,
// like Analytics (Slice 3) and Protection's bot actions (Slice 2).
// GET queues a leveling_snapshot; POST queues a
// leveling_update_settings whose bot-side apply merges the patch
// through the leveling service's own parser, writes it, then RE-READS
// the config and verifies every patched field. This route only
// reports a save when that read-back comes back clean.

const WAIT_TIMEOUT_MS = 45_000;
const WAIT_INTERVAL_MS = 1_500;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type CommandOutcome =
  | { kind: "completed"; result: Record<string, unknown> }
  | { kind: "failed"; error: string }
  | { kind: "timeout" };

async function waitForCommand(commandId: string): Promise<CommandOutcome> {
  const started = Date.now();
  let latest = await getBotCommand(commandId);
  while (
    latest &&
    latest.status !== "completed" &&
    latest.status !== "failed" &&
    Date.now() - started < WAIT_TIMEOUT_MS
  ) {
    await sleep(WAIT_INTERVAL_MS);
    latest = await getBotCommand(commandId);
  }
  if (!latest || latest.status === "failed") {
    return { kind: "failed", error: clean(latest?.error) || "The bot could not complete the command." };
  }
  if (latest.status !== "completed") return { kind: "timeout" };
  return { kind: "completed", result: (latest.result || {}) as Record<string, unknown> };
}

function timeoutJson(session: DashboardAuthSession) {
  return dashboardAuthJson(
    {
      ok: false,
      error: "The bot did not answer in time. It may be busy or restarting — try again in a moment.",
      error_code: "bot_timeout",
      retryable: true,
    },
    503,
    session
  );
}

export async function GET() {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);
    if (!guildId) {
      return dashboardAuthJson(
        { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
        409,
        session
      );
    }
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueLevelingSnapshot({ guildId, limit: 10, requestedBy: actorId });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = levelingSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back a leveling snapshot this page could not read.", error_code: "bad_snapshot" },
        502,
        session
      );
    }
    if (snapshot.status === "storage_unavailable") {
      return dashboardAuthJson(
        {
          ok: false,
          error: "The bot could not read this server's settings just now.",
          error_code: "storage_unavailable",
          retryable: true,
        },
        502,
        session
      );
    }
    const [channels, roles] = await Promise.all([
      listGuildLevelingChannels(guildId),
      listGuildLevelingRoles(guildId),
    ]);
    return dashboardAuthJson({ ok: true, guildId, snapshot, channels, roles }, 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}

// ---------------------------------------------------------------------
// POST: sanitize the patch dashboard-side (the bot re-parses through
// its own leveling parser regardless — this layer only shapes types
// and drops anything that isn't a real leveling field).
// ---------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function digitId(value: unknown): number | null {
  const text = clean(value);
  return /^\d+$/.test(text) ? Number(text) : null;
}

function sanitizePatch(raw: unknown): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (!isRecord(raw)) return patch;

  if (typeof raw.enabled === "boolean") patch.enabled = raw.enabled;
  if (typeof raw.remove_rewards_on_drop === "boolean") patch.remove_rewards_on_drop = raw.remove_rewards_on_drop;

  const voice = Number(raw.voice_xp_per_minute);
  if (Number.isFinite(voice)) patch.voice_xp_per_minute = Math.trunc(voice);
  const globalMultiplier = Number(raw.global_multiplier);
  if (Number.isFinite(globalMultiplier)) patch.global_multiplier = globalMultiplier;

  const rewardMode = clean(raw.reward_mode).toLowerCase();
  if (rewardMode === "stack" || rewardMode === "replace") patch.reward_mode = rewardMode;

  if (isRecord(raw.rewards)) {
    const rewards: Record<string, number> = {};
    for (const [levelText, roleRaw] of Object.entries(raw.rewards)) {
      const level = Math.trunc(Number(levelText));
      const roleId = digitId(roleRaw);
      if (level >= 2 && level <= 100 && roleId) rewards[String(level)] = roleId;
    }
    patch.rewards = rewards;
  }
  if (Array.isArray(raw.statroles)) {
    const statroles: { level: number; role_id: number }[] = [];
    for (const row of raw.statroles) {
      if (!isRecord(row)) continue;
      const level = Math.trunc(Number(row.level));
      const roleId = digitId(row.role_id);
      if (level >= 2 && level <= 100 && roleId) statroles.push({ level, role_id: roleId });
    }
    patch.statroles = statroles;
  }
  for (const key of ["no_xp_channel_ids", "no_xp_role_ids"] as const) {
    if (Array.isArray(raw[key])) {
      patch[key] = (raw[key] as unknown[]).map(digitId).filter((id): id is number => id !== null);
    }
  }
  for (const key of ["channel_multipliers", "role_multipliers"] as const) {
    if (isRecord(raw[key])) {
      const map: Record<string, number> = {};
      for (const [targetText, multRaw] of Object.entries(raw[key] as Record<string, unknown>)) {
        const target = digitId(targetText);
        const multiplier = Number(multRaw);
        if (target && Number.isFinite(multiplier)) map[String(target)] = multiplier;
      }
      patch[key] = map;
    }
  }

  const announceMode = clean(raw.announce_mode).toLowerCase();
  if ((ANNOUNCE_MODES as readonly string[]).includes(announceMode)) patch.announce_mode = announceMode;
  if ("announce_channel_id" in raw) {
    patch.announce_channel_id = digitId(raw.announce_channel_id); // null clears it bot-side
  }
  if (typeof raw.announce_message === "string") patch.announce_message = raw.announce_message.slice(0, 500);
  if (typeof raw.announce_pack === "string" && clean(raw.announce_pack)) {
    patch.announce_pack = clean(raw.announce_pack).toLowerCase();
  }
  if (typeof raw.rank_card_color === "string") patch.rank_card_color = clean(raw.rank_card_color).toLowerCase();
  if (isRecord(raw.level_announce_messages)) {
    const overrides: Record<string, string> = {};
    for (const [levelText, textRaw] of Object.entries(raw.level_announce_messages)) {
      const level = Math.trunc(Number(levelText));
      const text = clean(textRaw).slice(0, 500);
      if (level >= 2 && text) overrides[String(level)] = text;
    }
    patch.level_announce_messages = overrides;
  }

  const dxpAction = clean(raw.double_xp_action).toLowerCase();
  if (dxpAction === "start" || dxpAction === "clear") {
    patch.double_xp_action = dxpAction;
    const hours = Number(raw.double_xp_hours);
    if (Number.isFinite(hours)) patch.double_xp_hours = hours;
    const multiplier = Number(raw.double_xp_multiplier);
    if (Number.isFinite(multiplier)) patch.double_xp_multiplier = multiplier;
  }
  return patch;
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);
    if (!guildId) {
      return dashboardAuthJson(
        { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
        409,
        session
      );
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const patch = sanitizePatch(body.patch);
    if (!Object.keys(patch).length) {
      return dashboardAuthJson(
        { ok: false, error: "No valid leveling changes were sent.", error_code: "empty_patch" },
        400,
        session
      );
    }
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueLevelingUpdateSettings({
      guildId,
      settings: patch as Record<string, never>,
      requestedBy: actorId,
    });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const applied = levelingApplyFromResult(outcome.result);
    if (!applied || !applied.settings) {
      return dashboardAuthJson(
        { ok: false, error: "The bot's answer to the save could not be read.", error_code: "bad_result" },
        502,
        session
      );
    }
    if (applied.status !== "ok") {
      return dashboardAuthJson(
        {
          ok: false,
          error: `The save did not stick for: ${applied.mismatches.join(", ") || "unknown fields"}. The values shown now are what the bot actually has.`,
          error_code: "readback_mismatch",
          mismatches: applied.mismatches,
          settings: applied.settings,
        },
        409,
        session
      );
    }
    return dashboardAuthJson(
      { ok: true, guildId, verified: true, applied: applied.applied, settings: applied.settings },
      200,
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
