import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { getBotCommand, queueEmbedCommand } from "@/lib/botCommands";
import { embedSnapshotFromResult } from "@/lib/embedsLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Embed Studio editor for the selected server.
//
// The Studio library (drafts / templates / themes / media /
// published) lives behind the bot's own storage helpers — the legacy
// guild-config CAS or the v2 store, whichever the Discord Studio is
// using — so every read and write queues a bot command and the bot
// does the work: projects are validated by embed_studio_core, writes
// go through the Studio's own save path, and each write is re-read
// and verified bot-side before this route reports it. Mutations
// return the bot's fresh full snapshot, so the page adopts verified
// state, never its own optimistic copy.
//
// POST actions mirror the bot commands one-to-one: save_draft,
// delete_draft, save_template, save_theme, save_media, delete_item,
// publish. Publish covers plain projects (text, embeds, link
// buttons); the bot refuses role-button / form projects with the
// reason, and that refusal is shown to the user as-is.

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

async function runCommand(
  session: DashboardAuthSession,
  guildId: string,
  action: Parameters<typeof queueEmbedCommand>[0]["action"],
  payload: Record<string, unknown>
): Promise<{ result: Record<string, unknown> } | { response: Response }> {
  const actor = actorId(session);
  const command = await queueEmbedCommand({
    guildId,
    action,
    payload: { ...payload, actor_id: actor ?? "" },
    requestedBy: actor,
  });
  const outcome = await waitForCommand(command.id);
  if (outcome.kind === "failed") {
    return {
      response: dashboardAuthJson({ ok: false, error: outcome.error, error_code: "bot_failed" }, 502, session),
    };
  }
  if (outcome.kind === "timeout") return { response: timeoutJson(session) };
  return { result: outcome.result };
}

function snapshotOrError(session: DashboardAuthSession, result: Record<string, unknown>) {
  const snapshot = embedSnapshotFromResult(result.snapshot ?? result);
  if (!snapshot) {
    return {
      response: dashboardAuthJson(
        { ok: false, error: "The bot sent back a library this page could not read.", error_code: "bad_snapshot" },
        502,
        session
      ),
    };
  }
  return { snapshot };
}

export async function GET() {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);

    const run = await runCommand(session, guildId, "embed_library_snapshot", {});
    if ("response" in run) return run.response;
    const parsed = snapshotOrError(session, run.result);
    if ("response" in parsed) return parsed.response;
    return dashboardAuthJson(
      { ok: true, guildId, actorId: actorId(session), snapshot: parsed.snapshot },
      200,
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}

const POST_ACTIONS: Record<string, Parameters<typeof queueEmbedCommand>[0]["action"]> = {
  save_draft: "embed_save_draft",
  delete_draft: "embed_delete_draft",
  save_template: "embed_save_template",
  save_theme: "embed_save_theme",
  save_media: "embed_save_media",
  delete_item: "embed_delete_item",
  publish: "embed_publish",
};

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = selectedGuild(session);
    if (!guildId) return noGuildJson(session);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = clean(body.action);
    const command = POST_ACTIONS[action];
    if (!command) {
      return dashboardAuthJson(
        { ok: false, error: "Unsupported Embed Studio action.", error_code: "bad_action" },
        400,
        session
      );
    }

    const payload: Record<string, unknown> = { ...(body.payload as Record<string, unknown> | undefined) };
    const run = await runCommand(session, guildId, command, payload);
    if ("response" in run) return run.response;

    if (action === "publish") {
      const parsed = snapshotOrError(session, run.result);
      if ("response" in parsed) return parsed.response;
      return dashboardAuthJson(
        {
          ok: true,
          guildId,
          jumpUrl: clean(run.result.jump_url),
          channelName: clean(run.result.channel_name),
          tracked: run.result.tracked === true,
          snapshot: parsed.snapshot,
        },
        200,
        session
      );
    }

    const parsed = snapshotOrError(session, run.result);
    if ("response" in parsed) return parsed.response;
    return dashboardAuthJson(
      { ok: true, guildId, verified: run.result.verified === true, snapshot: parsed.snapshot },
      200,
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
