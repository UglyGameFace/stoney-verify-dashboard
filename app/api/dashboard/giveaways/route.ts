import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import {
  getBotCommand,
  queueGiveawayCreate,
  queueGiveawayEndEarly,
  queueGiveawayReroll,
  queueGiveawaysSnapshot,
} from "@/lib/botCommands";
import { giveawayActionFromResult, giveawaysSnapshotFromResult, type GiveawayActionResult } from "@/lib/giveawaysLive";
import { listGuildLevelingChannels, listGuildLevelingRoles } from "@/lib/levelingOptions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Giveaways for the selected server (revamp Slice 5).
//
// Giveaways and entries live in the bot's own Postgres — not this
// dashboard's Supabase data — so reads and actions go through the
// bot-command queue, like Analytics (Slice 3) and Leveling
// (Slice 4). There is no guild-level giveaway settings object in
// the bot: every rule is a per-giveaway field set at creation, so
// this route manages giveaways themselves.
//
// GET queues a giveaways_snapshot. POST queues one action:
// end_early / reroll run the same giveaway_runtime functions the
// Discord panel's buttons run, and create runs the panel's fully
// parameterized create path. Every action result carries the
// giveaway re-read by the bot after the action — this route reports
// exactly that state, never the hoped-for one.

const WAIT_TIMEOUT_MS = 60_000;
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
    const guildId = clean(session.selectedGuildId);
    if (!guildId) return noGuildJson(session);
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;
    const command = await queueGiveawaysSnapshot({ guildId, limit: 10, requestedBy: actorId });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = giveawaysSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back a giveaways snapshot this page could not read.", error_code: "bad_snapshot" },
        502,
        session
      );
    }
    if (snapshot.status === "storage_unavailable") {
      return dashboardAuthJson(
        {
          ok: false,
          error: "The bot could not read this server's giveaways just now.",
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
// POST actions. The bot re-validates everything through the giveaway
// service's own cleaners/clamps — this layer only shapes types and
// drops anything that isn't a real giveaway field.
// ---------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function digitId(value: unknown): number | null {
  const text = clean(value);
  return /^\d+$/.test(text) ? Number(text) : null;
}

function sanitizeCreateParams(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const params: Record<string, unknown> = {};
  if (typeof raw.prize === "string") params.prize = raw.prize.slice(0, 200);
  const channelId = digitId(raw.channel_id);
  if (channelId) params.channel_id = channelId;
  const duration = Number(raw.duration_minutes);
  if (Number.isFinite(duration)) params.duration_minutes = Math.trunc(duration);
  const startDelay = Number(raw.start_delay_minutes);
  if (Number.isFinite(startDelay)) params.start_delay_minutes = Math.trunc(startDelay);
  const winners = Number(raw.winner_count);
  if (Number.isFinite(winners)) params.winner_count = Math.trunc(winners);
  if ("required_role_id" in raw) params.required_role_id = digitId(raw.required_role_id) || 0;
  if ("winner_role_id" in raw) params.winner_role_id = digitId(raw.winner_role_id) || 0;
  if (Array.isArray(raw.ignored_role_ids)) {
    params.ignored_role_ids = (raw.ignored_role_ids as unknown[])
      .map(digitId)
      .filter((id): id is number => id !== null)
      .slice(0, 25);
  }
  if (isRecord(raw.bonus_entries)) {
    const bonus: Record<string, number> = {};
    for (const [roleText, bonusRaw] of Object.entries(raw.bonus_entries)) {
      const roleId = digitId(roleText);
      const amount = Number(bonusRaw);
      if (roleId && Number.isFinite(amount) && amount > 0) bonus[String(roleId)] = Math.trunc(amount);
    }
    params.bonus_entries = bonus;
  }
  if (typeof raw.dm_winners === "boolean") params.dm_winners = raw.dm_winners;
  const minLevel = Number(raw.min_level);
  if (Number.isFinite(minLevel)) params.min_level = Math.trunc(minLevel);
  return params;
}

const ACTION_FAILURE_COPY: Record<string, string> = {
  not_found: "That giveaway could not be found — it may have been removed. The list has been refreshed.",
  not_active: "That giveaway is no longer active, so it can't be ended early.",
  not_ended: "Only a finished giveaway can be rerolled.",
  no_entries: "That giveaway had no entries, so there is nobody to draw a new winner from.",
  unavailable: "The bot could not complete that action just now. The list has been refreshed.",
  storage_unavailable: "Giveaway storage is not reachable from the bot right now. Nothing was changed.",
  post_failed:
    "The giveaway was created but its entry message could not be posted, so nobody can enter it. End it from the bot in Discord and start a fresh one.",
};

function actionResponse(session: DashboardAuthSession, result: GiveawayActionResult) {
  if (result.status === "ok") {
    return dashboardAuthJson(
      { ok: true, guildId: clean(session.selectedGuildId), status: result.status, giveaway: result.giveaway, posted: result.posted, verified: result.verified },
      200,
      session
    );
  }
  if (result.status === "invalid") {
    return dashboardAuthJson(
      { ok: false, error: result.error || "The giveaway details were not valid.", error_code: "invalid", giveaway: result.giveaway },
      400,
      session
    );
  }
  return dashboardAuthJson(
    {
      ok: false,
      error: ACTION_FAILURE_COPY[result.status] || "The bot could not complete that action.",
      error_code: result.status,
      giveaway: result.giveaway,
    },
    409,
    session
  );
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);
    if (!guildId) return noGuildJson(session);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = clean(body.action).toLowerCase();
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;

    let commandId: string;
    if (action === "end_early" || action === "reroll") {
      const giveawayId = clean(body.giveaway_id);
      if (!/^\d+$/.test(giveawayId)) {
        return dashboardAuthJson(
          { ok: false, error: "Which giveaway? The action needs a giveaway id.", error_code: "missing_giveaway" },
          400,
          session
        );
      }
      const command =
        action === "end_early"
          ? await queueGiveawayEndEarly({ guildId, giveawayId, requestedBy: actorId })
          : await queueGiveawayReroll({ guildId, giveawayId, requestedBy: actorId });
      commandId = command.id;
    } else if (action === "create") {
      const params = sanitizeCreateParams(body.params);
      if (!params || !clean(params.prize) || !params.channel_id || !params.duration_minutes) {
        return dashboardAuthJson(
          { ok: false, error: "A giveaway needs a prize, a channel, and a duration.", error_code: "invalid" },
          400,
          session
        );
      }
      const command = await queueGiveawayCreate({
        guildId,
        params: params as Record<string, never>,
        requestedBy: actorId,
      });
      commandId = command.id;
    } else {
      return dashboardAuthJson(
        { ok: false, error: "Unknown giveaway action.", error_code: "unknown_action" },
        400,
        session
      );
    }

    const outcome = await waitForCommand(commandId);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const result = giveawayActionFromResult(outcome.result);
    if (!result) {
      return dashboardAuthJson(
        { ok: false, error: "The bot's answer to that action could not be read.", error_code: "bad_result" },
        502,
        session
      );
    }
    return actionResponse(session, result);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
