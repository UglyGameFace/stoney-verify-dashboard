import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { getBotCommand, queueServerSettingsSnapshot, queueServerSettingsUpdate } from "@/lib/botCommands";
import { serverSettingsApplyFromResult, serverSettingsSnapshotFromResult } from "@/lib/serverSettingsLive";
import { listGuildLevelingChannels, listGuildLevelingRoles } from "@/lib/levelingOptions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Server basics for the selected server (Server Settings page).
//
// The staff role and the modlog channel are top-level keys in the
// bot's guild config — so both handlers go through the bot-command
// queue, like Leveling and Economy. GET queues a
// server_settings_snapshot and ships the role/channel pickers
// alongside; POST queues a server_settings_update whose bot-side
// apply validates the ids against the guild, writes through the
// guild-config path, then RE-READS and verifies every patched field.
// This route only reports a save when that read-back comes back
// clean.
//
// Changing the staff role changes who counts as staff across the
// bot, so POST is manager-only (Manage Server or server owner) —
// the same line as backup restore and panic start.

const WAIT_TIMEOUT_MS = 45_000;
const WAIT_INTERVAL_MS = 500;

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

export async function GET() {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) {
      return dashboardAuthJson(
        { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
        409,
        session
      );
    }
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueServerSettingsSnapshot({ guildId, requestedBy: actorId });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = serverSettingsSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back server settings this page could not read.", error_code: "bad_snapshot" },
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
    const [roles, channels] = await Promise.all([
      listGuildLevelingRoles(guildId),
      listGuildLevelingChannels(guildId),
    ]);
    return dashboardAuthJson(
      { ok: true, guildId, snapshot, roles, channels, canManage: session.isServerManager },
      200,
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function idOrNull(value: unknown): string | null {
  if (value === null) return null;
  const text = clean(value);
  return /^\d+$/.test(text) ? text : null;
}

function sanitizePatch(raw: unknown): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  if (!isRecord(raw)) return patch;
  for (const key of ["staff_role_id", "modlog_channel_id"] as const) {
    if (!(key in raw)) continue;
    if (raw[key] === null) {
      patch[key] = null;
      continue;
    }
    const id = idOrNull(raw[key]);
    if (!id) return null; // a malformed id fails the whole patch
    patch[key] = Number(id);
  }
  return patch;
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    if (!session.isServerManager) {
      return dashboardAuthJson(
        {
          ok: false,
          error: "Only a server manager can change the server's basic wiring.",
          error_code: "manager_access_required",
        },
        403,
        session
      );
    }
    const guildId = selectedGuild(session);
    if (!guildId) {
      return dashboardAuthJson(
        { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
        409,
        session
      );
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const patch = sanitizePatch(body.patch);
    if (!patch || !Object.keys(patch).length) {
      return dashboardAuthJson(
        { ok: false, error: "No valid server changes were sent.", error_code: "empty_patch" },
        400,
        session
      );
    }
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueServerSettingsUpdate({
      guildId,
      settings: patch as Record<string, never>,
      requestedBy: actorId,
    });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const applied = serverSettingsApplyFromResult(outcome.result);
    if (!applied || !applied.settings) {
      return dashboardAuthJson(
        { ok: false, error: "The bot's answer to the save could not be read.", error_code: "bad_result" },
        502,
        session
      );
    }
    if (applied.status === "invalid") {
      return dashboardAuthJson(
        { ok: false, error: applied.error || "The bot rejected those values.", error_code: "invalid_value", settings: applied.settings },
        422,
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
