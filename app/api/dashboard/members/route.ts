import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import {
  getBotCommand,
  queueMemberDetail,
  queueMembersSnapshot,
  queueQuarantineRestore,
} from "@/lib/botCommands";
import {
  memberDetailFromResult,
  membersSnapshotFromResult,
  quarantineRestoreFromResult,
  type MemberDetail,
} from "@/lib/membersLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Members for the selected server (revamp Slice 7).
//
// Member information used to be scattered — Home deep-linked into
// the transitional tickets workspace's #members tab, verification
// reads lived on the Verification page, quarantine on Protection,
// XP on Engagement. Now both reads go through the bot-command
// queue, like Slices 2–6: GET queues a members_snapshot (the bot's
// cached roster enriched with bulk XP, quarantine state and warning
// counts, with search / filters / pagination applied bot-side) or,
// with ?user_id=, a member_detail (verification, leveling,
// quarantine, warnings and history from the earlier slices' own
// stores). POST runs the page's one write — quarantine restore —
// through Slice 2's quarantine_restore command, then RE-READS the
// member detail so the page only reports the restore against the
// state the bot actually has afterwards.
//
// No other moderation actions are exposed here: the bot has no
// queue-callable service for quarantine-engage / kick / ban /
// timeout (anti-nuke containment is a kick-first incident response,
// not a staff button), and this route does not invent one.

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

async function loadDetail(
  guildId: string,
  userId: string,
  session: DashboardAuthSession
): Promise<{ detail: MemberDetail } | { response: Response }> {
  const command = await queueMemberDetail({ guildId, userId, requestedBy: actorId(session) });
  const outcome = await waitForCommand(command.id);
  if (outcome.kind === "failed") {
    return {
      response: dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session),
    };
  }
  if (outcome.kind === "timeout") return { response: timeoutJson(session) };
  const detail = memberDetailFromResult(outcome.result);
  if (!detail) {
    return {
      response: dashboardAuthJson(
        { ok: false, error: "The bot sent back a member record this page could not read.", error_code: "bad_result" },
        502,
        session
      ),
    };
  }
  if (detail.status === "member_not_found") {
    return {
      response: dashboardAuthJson(
        { ok: false, error: "That member could not be found in this server.", error_code: "member_not_found" },
        404,
        session
      ),
    };
  }
  if (detail.status !== "ok") {
    return {
      response: dashboardAuthJson(
        {
          ok: false,
          error: "The bot could not read this member just now.",
          error_code: detail.status,
          retryable: true,
        },
        502,
        session
      ),
    };
  }
  return { detail };
}

export async function GET(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const url = new URL(request.url);
    const userId = clean(url.searchParams.get("user_id"));

    if (userId) {
      const loaded = await loadDetail(guildId, userId, session);
      if ("response" in loaded) return loaded.response;
      return dashboardAuthJson({ ok: true, guildId, detail: loaded.detail }, 200, session);
    }

    const page = Number(url.searchParams.get("page"));
    const pageSize = Number(url.searchParams.get("page_size"));
    const command = await queueMembersSnapshot({
      guildId,
      search: clean(url.searchParams.get("search")),
      filter: clean(url.searchParams.get("filter")) || "all",
      roleId: clean(url.searchParams.get("role_id")) || null,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      requestedBy: actorId(session),
    });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const snapshot = membersSnapshotFromResult(outcome.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back a member list this page could not read.", error_code: "bad_snapshot" },
        502,
        session
      );
    }
    if (snapshot.status !== "ok") {
      return dashboardAuthJson(
        {
          ok: false,
          error:
            snapshot.status === "roster_unavailable"
              ? "The bot's member list isn't ready yet — it fills in as the bot syncs the server. Try again in a moment."
              : "The bot could not read this server's member data just now.",
          error_code: snapshot.status,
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
// POST: one action. "restore" hands a quarantined member's saved
// roles back through Slice 2's quarantine_restore command (the same
// function the Discord incident post's button runs), then re-reads
// the member detail — the response carries the restore outcome AND
// the verified post-restore state.
// ---------------------------------------------------------------------

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = clean(body.action);

    if (action !== "restore") {
      return dashboardAuthJson(
        { ok: false, error: "Unsupported members action.", error_code: "bad_action" },
        400,
        session
      );
    }
    const userId = clean(body.user_id);
    if (!userId) {
      return dashboardAuthJson(
        { ok: false, error: "A member is required for a restore.", error_code: "bad_request" },
        400,
        session
      );
    }

    const command = await queueQuarantineRestore({ guildId, userId, requestedBy: actorId(session) });
    const outcome = await waitForCommand(command.id);
    if (outcome.kind === "failed") {
      return dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session);
    }
    if (outcome.kind === "timeout") return timeoutJson(session);

    const restore = quarantineRestoreFromResult(outcome.result);
    if (!restore) {
      return dashboardAuthJson(
        { ok: false, error: "The bot's answer to the restore could not be read.", error_code: "bad_result" },
        502,
        session
      );
    }
    if (restore.status === "storage_unavailable") {
      return dashboardAuthJson(
        {
          ok: false,
          error: "Quarantine storage isn't reachable right now — nothing was restored.",
          error_code: "storage_unavailable",
          retryable: true,
        },
        502,
        session
      );
    }
    if (restore.status === "member_absent") {
      return dashboardAuthJson(
        {
          ok: false,
          error: "That member isn't in the server right now, so their saved roles are still being held.",
          error_code: "member_absent",
        },
        409,
        session
      );
    }

    // Read-back: the restore only counts against the state the bot
    // reports now (the member should no longer read as held).
    const loaded = await loadDetail(guildId, userId, session);
    if ("response" in loaded) return loaded.response;
    return dashboardAuthJson(
      { ok: true, guildId, restore, detail: loaded.detail },
      200,
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
