import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { getBotCommand, queueStarboardSnapshot, queueStarboardUpdateSettings } from "@/lib/botCommands";
import { starboardApplyFromResult, starboardSnapshotFromResult } from "@/lib/starboardLive";
import { listGuildLevelingChannels, listGuildLevelingRoles } from "@/lib/levelingOptions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Starboard for the selected server (revamp Slice 5).
//
// Settings live in the bot's guild config (starboard_settings_v1)
// and the post stats in the bot's own Postgres — neither is this
// dashboard's Supabase data — so both handlers go through the
// bot-command queue, like Leveling (Slice 4). GET queues a
// starboard_snapshot; POST queues a starboard_update_settings whose
// bot-side apply merges the patch through the starboard service's
// own parser, writes it, then RE-READS the config and verifies every
// patched field. This route only reports a save when that read-back
// comes back clean.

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

function selectedGuild(session: DashboardAuthSession): string {
  return clean(session.selectedGuildId);
}

function noGuildJson(session: DashboardAuthSession) {
  return dashboardAuthJson(
    { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
    409,
    session
  );
}

export async function GET() {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueStarboardSnapshot({ guildId, limit: 10, requestedBy: actorId });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = starboardSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back a starboard snapshot this page could not read.", error_code: "bad_snapshot" },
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
// its own starboard parser regardless — this layer only shapes types
// and drops anything that isn't a real starboard field; the bot has
// no self-star setting and no ignored-roles list, so neither can be
// smuggled in here).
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
  if (typeof raw.delete_below_threshold === "boolean") patch.delete_below_threshold = raw.delete_below_threshold;
  if ("channel_id" in raw) patch.channel_id = digitId(raw.channel_id); // null clears it bot-side
  if (typeof raw.emoji === "string" && clean(raw.emoji)) patch.emoji = clean(raw.emoji).slice(0, 64);
  const threshold = Number(raw.threshold);
  if (Number.isFinite(threshold)) patch.threshold = Math.trunc(threshold);
  if (Array.isArray(raw.ignored_channel_ids)) {
    patch.ignored_channel_ids = (raw.ignored_channel_ids as unknown[])
      .map(digitId)
      .filter((id): id is number => id !== null)
      .slice(0, 50);
  }
  return patch;
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const patch = sanitizePatch(body.patch);
    if (!Object.keys(patch).length) {
      return dashboardAuthJson(
        { ok: false, error: "No valid starboard changes were sent.", error_code: "empty_patch" },
        400,
        session
      );
    }
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueStarboardUpdateSettings({
      guildId,
      settings: patch as Record<string, never>,
      requestedBy: actorId,
    });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const applied = starboardApplyFromResult(outcome.result);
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
