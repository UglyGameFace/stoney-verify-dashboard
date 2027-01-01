import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import {
  getBotCommand,
  queueVerificationDecide,
  queueVerificationSnapshot,
  queueVerificationUpdateSettings,
} from "@/lib/botCommands";
import {
  verificationApplyFromResult,
  verificationDecideFromResult,
  verificationSnapshotFromResult,
} from "@/lib/verificationLive";
import { listGuildLevelingChannels, listGuildLevelingRoles } from "@/lib/levelingOptions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Verification for the selected server (revamp Slice 6).
//
// The old page could only READ counts and results; every setting
// lived in the Discord setup panels. Now both handlers go through
// the bot-command queue, like Leveling / Starboard: GET queues a
// verification_snapshot (config derived through the bot's own
// policy modules + the pending staff-review queue + month counts);
// POST either saves settings (the bot runs its own savers/parsers,
// writes, then RE-READS and verifies every patched field — this
// route only reports a save when that read-back is clean) or runs a
// staff decision (the bot resolves the member's token itself and
// calls the same service functions the Discord staff panel calls).
//
// Locked facts are not settings and cannot be smuggled in here: the
// age gate (the provider flow's fixed over-21 rule), provider
// routing (chosen on the verify site), and the storage rule
// (pass/fail + provider + date only).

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

function actorId(session: DashboardAuthSession): string | null {
  return clean(session.user?.discord_id || session.discordUser?.id || "") || null;
}

export async function GET() {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const command = await queueVerificationSnapshot({ guildId, limit: 10, requestedBy: actorId(session) });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = verificationSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back a verification snapshot this page could not read.", error_code: "bad_snapshot" },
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
// POST: two actions. "update" sanitizes the settings patch
// dashboard-side (the bot re-derives everything through its own
// policy modules regardless — this layer only shapes types and
// drops anything that isn't a real verification field). "decide"
// runs a staff approve / deny for one pending queue member.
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

  if (typeof raw.simple_verify === "boolean") patch.simple_verify = raw.simple_verify;
  if (typeof raw.voice_verify === "boolean") patch.voice_verify = raw.voice_verify;
  if (typeof raw.id_verify === "boolean") patch.id_verify = raw.id_verify;
  for (const key of [
    "verified_role_id",
    "unverified_role_id",
    "resident_role_id",
    "verify_channel_id",
    "vc_verify_channel_id",
    "vc_verify_queue_channel_id",
  ] as const) {
    if (key in raw) patch[key] = digitId(raw[key]); // null clears it bot-side
  }
  const kickHours = Number(raw.verify_kick_hours);
  if (Number.isFinite(kickHours)) patch.verify_kick_hours = Math.trunc(kickHours);
  if (typeof raw.verification_wait_timer_enabled === "boolean") {
    patch.verification_wait_timer_enabled = raw.verification_wait_timer_enabled;
  }
  const gateMode = clean(raw.join_gate_mode).toLowerCase();
  if (["off", "flag", "kick", "ban"].includes(gateMode)) patch.join_gate_mode = gateMode;
  const gateThreshold = Number(raw.join_gate_threshold);
  if (Number.isFinite(gateThreshold)) patch.join_gate_threshold = Math.trunc(gateThreshold);
  return patch;
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = clean(body.action) || "update";

    if (action === "decide") {
      const userId = clean(body.user_id);
      const decision = clean(body.decision).toLowerCase();
      if (!userId || (decision !== "approve" && decision !== "deny")) {
        return dashboardAuthJson(
          { ok: false, error: "A queue member and an approve / deny decision are required.", error_code: "bad_decision" },
          400,
          session
        );
      }
      const command = await queueVerificationDecide({
        guildId,
        userId,
        decision: decision as "approve" | "deny",
        requestedBy: actorId(session),
      });
      const outcome = await waitForCommand(command.id);
      if (outcome.kind === "failed") {
        return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
      }
      if (outcome.kind === "timeout") return timeoutJson(session);
      const decided = verificationDecideFromResult(outcome.result);
      if (!decided) {
        return dashboardAuthJson(
          { ok: false, error: "The bot's answer to the decision could not be read.", error_code: "bad_result" },
          502,
          session
        );
      }
      if (decided.status === "not_pending") {
        return dashboardAuthJson(
          { ok: false, error: "That verification is no longer waiting — it may already be decided. The queue has been refreshed.", error_code: "not_pending" },
          409,
          session
        );
      }
      if (decided.status !== "ok") {
        return dashboardAuthJson(
          {
            ok: false,
            error: decided.message || "The decision could not be completed by the bot.",
            error_code: decided.status,
          },
          502,
          session
        );
      }
      return dashboardAuthJson({ ok: true, guildId, decided }, 200, session);
    }

    const patch = sanitizePatch(body.patch);
    if (!Object.keys(patch).length) {
      return dashboardAuthJson(
        { ok: false, error: "No valid verification changes were sent.", error_code: "empty_patch" },
        400,
        session
      );
    }
    const command = await queueVerificationUpdateSettings({
      guildId,
      settings: patch as Record<string, never>,
      requestedBy: actorId(session),
    });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const applied = verificationApplyFromResult(outcome.result);
    if (!applied || !applied.config) {
      return dashboardAuthJson(
        { ok: false, error: "The bot's answer to the save could not be read.", error_code: "bad_result" },
        502,
        session
      );
    }
    if (applied.status === "id_not_allowed") {
      return dashboardAuthJson(
        {
          ok: false,
          error: applied.detail || "ID verification is not available for this server.",
          error_code: "id_not_allowed",
          config: applied.config,
        },
        409,
        session
      );
    }
    if (applied.status === "invalid") {
      return dashboardAuthJson(
        {
          ok: false,
          error: applied.detail || "The bot refused those values; nothing was saved.",
          error_code: "invalid_patch",
          config: applied.config,
        },
        400,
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
          config: applied.config,
        },
        409,
        session
      );
    }
    return dashboardAuthJson(
      { ok: true, guildId, verified: true, applied: applied.applied, config: applied.config },
      200,
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
