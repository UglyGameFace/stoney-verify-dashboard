import { NextResponse } from "next/server";
import { readUserDashboard, viewerFromSession } from "@/lib/userDashboard";
import { getSession } from "@/lib/auth-server";
import { getSelectedGuildId } from "@/lib/guild-selection";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function clean(value) {
  return String(value || "").trim();
}

function obj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function json(payload, status = 200) {
  const code = clean(payload.error_code) || (status === 401 ? "signed_out" : status === 428 ? "selected_server_required" : status >= 500 ? "server_error" : "invalid_request");
  const body = status >= 400
    ? { ...payload, ok: false, error: payload.error || "Request failed.", error_code: code, needsServerSelection: payload.needsServerSelection ?? code === "selected_server_required", retryable: payload.retryable ?? false }
    : payload;
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" } });
}

function signedOut() {
  return json({ error: "Discord login required.", error_code: "signed_out" }, 401);
}

export async function GET(request) {
  try {
    const session = obj(await getSession());
    if (!Object.keys(session).length) return signedOut();

    const guildId = clean(getSelectedGuildId());
    if (!guildId) return json({ error: "Select a server before opening the user dashboard.", error_code: "selected_server_required", needsServerSelection: true }, 428);

    const viewer = viewerFromSession(session, guildId);
    if (!viewer.discord_id) return signedOut();

    const ticketsOnly = new URL(request.url).searchParams.get("view") === "tickets";
    return json(await readUserDashboard(viewer, guildId, ticketsOnly ? "tickets" : "all"));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Failed to load user dashboard.", error_code: "server_error" }, 500);
  }
}
