import { NextRequest } from "next/server";
import { requireDashboardStaffSession, dashboardAuthJson, dashboardAuthErrorJson, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { loadTicketQueue } from "@/lib/ticketQueue";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function normalizeNullable(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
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
      unclaimed: typeof payload.unclaimed === "number" ? payload.unclaimed : rows.length,
      claimed: Number(payload.claimed || 0),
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
    if (!guildId) return buildErrorResponse("Select a server before loading unclaimed tickets.", 428, session, { error_code: "selected_server_required", needsServerSelection: true });

    const data = await loadTicketQueue(guildId);
    const rows = data.rows.filter((row) => row.is_unclaimed);

    return buildSuccessResponse(
      {
        selectedGuildId: guildId,
        queue: rows,
        tickets: rows,
        total: data.total,
        unclaimed: data.unclaimed,
        claimed: data.claimed,
        staff_id: normalizeNullable(session.user.discord_id) || undefined,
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
