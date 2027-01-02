import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { getBotCommand, queueEconomySnapshot, queueEconomyUpdateSettings } from "@/lib/botCommands";
import { economyApplyFromResult, economySnapshotFromResult } from "@/lib/economyLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Economy for the selected server (Engagement tab, parity wiring).
//
// Settings live in the bot's guild config (economy_settings_v1) and
// balances in the bot's own Postgres — so both handlers go through the
// bot-command queue, like Leveling. GET queues an economy_snapshot;
// POST queues an economy_update_settings whose bot-side apply merges
// the patch through the economy service's own parser, writes it, then
// RE-READS the config and verifies every patched field. This route
// only reports a save when that read-back comes back clean. The bot
// never flips `enabled` on its own — turning the economy on is always
// an explicit staff save from this page (or /dank in Discord).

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
    const command = await queueEconomySnapshot({ guildId, limit: 10, requestedBy: actorId });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = economySnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back an economy snapshot this page could not read.", error_code: "bad_snapshot" },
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
    return dashboardAuthJson({ ok: true, guildId, snapshot }, 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}

// ---------------------------------------------------------------------
// POST: sanitize the patch dashboard-side (the bot re-parses through
// its own economy parser regardless — this layer only shapes types
// and drops anything that isn't a real economy field).
// ---------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const INT_FIELDS = [
  "daily_amount",
  "earn_amount",
  "pay_cap",
  "pay_cooldown_seconds",
  "weekly_amount",
  "work_min_amount",
  "work_max_amount",
  "work_cooldown_seconds",
  "max_bet",
] as const;

function sanitizePatch(raw: unknown): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (!isRecord(raw)) return patch;

  if (typeof raw.enabled === "boolean") patch.enabled = raw.enabled;
  if (typeof raw.gambling_enabled === "boolean") patch.gambling_enabled = raw.gambling_enabled;
  if (typeof raw.currency_name === "string" && clean(raw.currency_name)) {
    patch.currency_name = clean(raw.currency_name).slice(0, 24);
  }
  for (const key of INT_FIELDS) {
    const value = Number(raw[key]);
    if (Number.isFinite(value)) patch[key] = Math.trunc(value);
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
        { ok: false, error: "No valid economy changes were sent.", error_code: "empty_patch" },
        400,
        session
      );
    }
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueEconomyUpdateSettings({
      guildId,
      settings: patch as Record<string, never>,
      requestedBy: actorId,
    });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const applied = economyApplyFromResult(outcome.result);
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
