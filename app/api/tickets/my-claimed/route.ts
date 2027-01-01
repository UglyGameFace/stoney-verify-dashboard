import { NextRequest } from "next/server";
import { requireDashboardStaffSession, dashboardAuthJson, dashboardAuthErrorJson, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { loadTicketQueue } from "@/lib/ticketQueue";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SessionLike = {
  user?: {
    discord_id?: string | null;
    id?: string | null;
    user_id?: string | null;
    username?: string | null;
    name?: string | null;
  } | null;
  discordUser?: {
    id?: string | null;
    username?: string | null;
  } | null;
};

function normalizeNullable(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

function resolveStaffIdFromSession(session: SessionLike): string {
  return (
    normalizeNullable(session?.user?.discord_id) ||
    normalizeNullable(session?.user?.id) ||
    normalizeNullable(session?.user?.user_id) ||
    normalizeNullable(session?.discordUser?.id) ||
    ""
  );
}

function buildErrorResponse(message: string, status = 500, session: DashboardAuthSession | null = null, extra: Record<string, unknown> = {}) {
  return dashboardAuthJson({ ok: false, error: message, ...extra }, status, session);
}

function buildSuccessResponse(
  payload: {
    selectedGuildId: string;
    queue?: unknown[];
    tickets?: unknown[];
    total?: number;
    unclaimed?: number;
    claimed?: number;
    staff_id?: string;
    staff_name?: string;
  },
  session: DashboardAuthSession | null
) {
  const rows = Array.isArray(payload.tickets) ? payload.tickets : Array.isArray(payload.queue) ? payload.queue : [];

  return dashboardAuthJson(
    {
      ok: true,
      selectedGuildId: payload.selectedGuildId,
      queue: rows,
      tickets: rows,
      total: Number(payload.total || rows.length || 0),
      unclaimed: Number(payload.unclaimed || 0),
      claimed: typeof payload.claimed === "number" ? payload.claimed : rows.length,
      staff_id: payload.staff_id || null,
      staff_name: payload.staff_name || null,
    },
    200,
    session
  );
}

async function handleRequest(_req: NextRequest) {
  let session: DashboardAuthSession | null = null;

  try {
    session = await requireDashboardStaffSession();
    const guildId = normalizeNullable(session.selectedGuildId) || "";
    const staffId = resolveStaffIdFromSession(session as SessionLike);

    if (!guildId) return buildErrorResponse("Select a server before loading your claimed tickets.", 428, session, { error_code: "selected_server_required", needsServerSelection: true });
    if (!staffId) return buildErrorResponse("Could not identify signed-in staff member.", 400, session, { error_code: "invalid_request", selectedGuildId: guildId });

    const data = await loadTicketQueue(guildId);
    const rows = data.rows.filter((row) => String(row.claimed_by_id || "") === staffId);

    return buildSuccessResponse(
      {
        selectedGuildId: guildId,
        queue: rows,
        tickets: rows,
        total: data.total,
        unclaimed: data.unclaimed,
        claimed: data.claimed,
        staff_id: staffId,
        staff_name: normalizeNullable(session.user.username) || undefined,
      },
      session
    );
  } catch (error) {
    return dashboardAuthErrorJson(error, session, 500);
  }
}

export async function GET(req: NextRequest) {
  return handleRequest(req);
}

export async function POST(req: NextRequest) {
  return handleRequest(req);
}
