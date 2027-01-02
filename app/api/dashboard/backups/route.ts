import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import {
  getBotCommand,
  queueBackupCreate,
  queueBackupDelete,
  queueBackupRestoreExecute,
  queueBackupRestorePlan,
  queueBackupSetPinned,
  queueBackupsSnapshot,
  queueBackupsUpdateSchedule,
} from "@/lib/botCommands";
import {
  backupScheduleApplyFromResult,
  backupsSnapshotFromResult,
  restorePlanFromResult,
} from "@/lib/backupsLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Backups for the selected server (revamp Slice 6).
//
// Snapshots live in the bot's own Postgres and the schedule in its
// guild config, so everything goes through the bot-command queue.
// Restores are plan-first, exactly like the bot's Discord panel:
// "plan" queues a DRY RUN (the bot builds the restore plan and runs
// preflight; nothing changes), and "execute" queues the real run —
// the bot rebuilds the plan itself (never round-tripped), takes a
// pre-restore safety backup, and applies. Execute can take a while,
// so it returns the command id and the page polls the command until
// it completes. Deletes run bot-side only after this route's own
// per-backup confirm reaches it — one backup, named, never bundled.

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
    const command = await queueBackupsSnapshot({ guildId, limit: 25, requestedBy: actorId(session) });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = backupsSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back a backups snapshot this page could not read.", error_code: "bad_snapshot" },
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
    return dashboardAuthJson({ ok: true, guildId, snapshot, canManage: session.isServerManager }, 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function backupIdOf(body: Record<string, unknown>): number {
  const id = Math.trunc(Number(body.backup_id));
  return Number.isFinite(id) && id > 0 ? id : 0;
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = clean(body.action);
    const requestedBy = actorId(session);

    // Destructive actions are manager-only (owner decision 2027-01-01):
    // restoring a snapshot overwrites live server state, and deleting a
    // backup destroys the recovery point. Creating, scheduling, pinning
    // and planning a restore stay open to all staff.
    if ((action === "execute" || action === "delete") && !session.isServerManager) {
      return dashboardAuthJson(
        {
          ok: false,
          error: "This action is manager-only. Ask someone with the Manage Server permission to do it.",
          error_code: "manager_access_required",
        },
        403,
        session
      );
    }

    if (action === "schedule") {
      const raw = isRecord(body.schedule) ? body.schedule : {};
      const patch: Record<string, unknown> = {};
      if (typeof raw.enabled === "boolean") patch.enabled = raw.enabled;
      const interval = clean(raw.interval).toLowerCase();
      if (interval) patch.interval = interval;
      if (!Object.keys(patch).length) {
        return dashboardAuthJson(
          { ok: false, error: "No valid schedule changes were sent.", error_code: "empty_patch" },
          400,
          session
        );
      }
      const command = await queueBackupsUpdateSchedule({
        guildId,
        schedule: patch as Record<string, never>,
        requestedBy,
      });
      const outcome = await waitForCommand(command.id);
      if (outcome.kind === "failed") {
        return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
      }
      if (outcome.kind === "timeout") return timeoutJson(session);
      const applied = backupScheduleApplyFromResult(outcome.result);
      if (!applied || !applied.schedule) {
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
            error: `The schedule save did not stick for: ${applied.mismatches.join(", ") || "unknown fields"}.`,
            error_code: "readback_mismatch",
            mismatches: applied.mismatches,
            schedule: applied.schedule,
          },
          409,
          session
        );
      }
      return dashboardAuthJson(
        { ok: true, guildId, verified: true, applied: applied.applied, schedule: applied.schedule },
        200,
        session
      );
    }

    if (action === "create") {
      const command = await queueBackupCreate({ guildId, requestedBy });
      const outcome = await waitForCommand(command.id);
      if (outcome.kind === "failed") {
        return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
      }
      if (outcome.kind === "timeout") return timeoutJson(session);
      const result = outcome.result;
      const status = clean(result.status);
      if (status === "pro_required") {
        return dashboardAuthJson(
          { ok: false, error: clean(result.detail) || "Creating backups is a Dank Shield Pro action on this server.", error_code: "pro_required" },
          403,
          session
        );
      }
      if (status === "too_large") {
        return dashboardAuthJson(
          { ok: false, error: clean(result.detail) || "This server's structure is too large to save as one backup.", error_code: "too_large" },
          409,
          session
        );
      }
      if (status !== "ok") {
        return dashboardAuthJson(
          { ok: false, error: clean(result.detail) || "The backup could not be created.", error_code: "create_failed" },
          502,
          session
        );
      }
      return dashboardAuthJson({ ok: true, guildId, backup: result.backup ?? null }, 200, session);
    }

    if (action === "plan") {
      const backupId = backupIdOf(body);
      if (!backupId) {
        return dashboardAuthJson({ ok: false, error: "Missing backup.", error_code: "bad_backup" }, 400, session);
      }
      const command = await queueBackupRestorePlan({ guildId, backupId, requestedBy });
      const outcome = await waitForCommand(command.id);
      if (outcome.kind === "failed") {
        return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
      }
      if (outcome.kind === "timeout") return timeoutJson(session);
      const plan = restorePlanFromResult(outcome.result);
      if (!plan) {
        return dashboardAuthJson(
          { ok: false, error: "The bot's restore plan could not be read.", error_code: "bad_result" },
          502,
          session
        );
      }
      if (plan.status === "not_found") {
        return dashboardAuthJson(
          { ok: false, error: "That backup no longer exists.", error_code: "not_found" },
          404,
          session
        );
      }
      if (plan.status !== "ok") {
        return dashboardAuthJson(
          { ok: false, error: "The restore plan could not be built.", error_code: "plan_failed" },
          502,
          session
        );
      }
      return dashboardAuthJson({ ok: true, guildId, plan }, 200, session);
    }

    if (action === "execute") {
      const backupId = backupIdOf(body);
      if (!backupId) {
        return dashboardAuthJson({ ok: false, error: "Missing backup.", error_code: "bad_backup" }, 400, session);
      }
      // No waiting here: a restore can run for minutes. The page
      // polls /api/bot-commands/[id] for the outcome.
      const command = await queueBackupRestoreExecute({
        guildId,
        backupId,
        deleteConfirmed: body.delete_confirmed === true,
        requestedBy,
      });
      return dashboardAuthJson({ ok: true, guildId, queued: true, commandId: command.id }, 202, session);
    }

    if (action === "pin") {
      const backupId = backupIdOf(body);
      if (!backupId || typeof body.pinned !== "boolean") {
        return dashboardAuthJson({ ok: false, error: "Missing backup or pin state.", error_code: "bad_backup" }, 400, session);
      }
      const command = await queueBackupSetPinned({ guildId, backupId, pinned: body.pinned, requestedBy });
      const outcome = await waitForCommand(command.id);
      if (outcome.kind === "failed") {
        return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
      }
      if (outcome.kind === "timeout") return timeoutJson(session);
      const status = clean(outcome.result.status);
      if (status === "not_found") {
        return dashboardAuthJson({ ok: false, error: "That backup no longer exists.", error_code: "not_found" }, 404, session);
      }
      if (status !== "ok") {
        return dashboardAuthJson(
          { ok: false, error: "The pin change did not read back as saved.", error_code: "readback_mismatch" },
          409,
          session
        );
      }
      return dashboardAuthJson(
        { ok: true, guildId, backupId, pinned: outcome.result.pinned === true },
        200,
        session
      );
    }

    if (action === "delete") {
      const backupId = backupIdOf(body);
      if (!backupId) {
        return dashboardAuthJson({ ok: false, error: "Missing backup.", error_code: "bad_backup" }, 400, session);
      }
      const command = await queueBackupDelete({ guildId, backupId, requestedBy });
      const outcome = await waitForCommand(command.id);
      if (outcome.kind === "failed") {
        return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
      }
      if (outcome.kind === "timeout") return timeoutJson(session);
      const status = clean(outcome.result.status);
      if (status === "not_found") {
        return dashboardAuthJson({ ok: false, error: "That backup no longer exists.", error_code: "not_found" }, 404, session);
      }
      if (status !== "ok") {
        return dashboardAuthJson(
          { ok: false, error: "The delete could not be confirmed — the backup may still exist.", error_code: "delete_unconfirmed" },
          409,
          session
        );
      }
      return dashboardAuthJson(
        { ok: true, guildId, backupId, label: clean(outcome.result.label) },
        200,
        session
      );
    }

    return dashboardAuthJson({ ok: false, error: "Unknown backups action.", error_code: "bad_action" }, 400, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
