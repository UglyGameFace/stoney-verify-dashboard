import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { getBotCommand, queueAnalyticsSnapshot } from "@/lib/botCommands";
import { ANALYTICS_WINDOWS, analyticsSnapshotFromResult } from "@/lib/analyticsLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Analytics for the selected server (revamp Slice 3).
//
// The bot's analytics aggregates live in the bot's own Postgres, not in
// this dashboard's Supabase project, so there is nothing to read
// directly: this route queues an `analytics_snapshot` bot_command and
// waits server-side for the bot's worker (polls ~every 5s) to return
// the snapshot as the command result — the same queue pattern the
// Protection page uses for quarantine_list. A timeout is reported as
// its own honest state, never as zeros.

const WAIT_TIMEOUT_MS = 45_000;
const WAIT_INTERVAL_MS = 1_500;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET(request: Request) {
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

    const daysParam = Number(new URL(request.url).searchParams.get("days") || 30);
    const days = (ANALYTICS_WINDOWS as readonly number[]).includes(daysParam) ? daysParam : 30;
    const actorId = clean(session.user?.discord_id || session.discordUser?.id || "") || null;

    const command = await queueAnalyticsSnapshot({ guildId, days, requestedBy: actorId });

    const started = Date.now();
    let latest = await getBotCommand(command.id);
    while (latest && latest.status !== "completed" && latest.status !== "failed" && Date.now() - started < WAIT_TIMEOUT_MS) {
      await sleep(WAIT_INTERVAL_MS);
      latest = await getBotCommand(command.id);
    }

    if (!latest || latest.status === "failed") {
      return dashboardAuthJson(
        {
          ok: false,
          error: clean(latest?.error) || "The bot could not build the analytics snapshot.",
          error_code: "bot_failed",
        },
        502,
        session
      );
    }
    if (latest.status !== "completed") {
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

    const snapshot = analyticsSnapshotFromResult(latest.result);
    if (!snapshot) {
      return dashboardAuthJson(
        { ok: false, error: "The bot sent back an analytics snapshot this page could not read.", error_code: "bad_snapshot" },
        502,
        session
      );
    }
    return dashboardAuthJson({ ok: true, guildId, snapshot }, 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
