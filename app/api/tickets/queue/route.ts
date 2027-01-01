import { NextRequest } from "next/server";
import { requireDashboardStaffSession, dashboardAuthJson, dashboardAuthErrorJson, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { loadTicketQueue } from "@/lib/ticketQueue";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function buildErrorResponse(message: string, status = 500, session: DashboardAuthSession | null = null, extra: Record<string, unknown> = {}) {
  return dashboardAuthJson(
    {
      ok: false,
      error: message,
      ...extra,
    },
    status,
    session
  );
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
  return dashboardAuthJson(
    {
      ok: true,
      selectedGuildId: payload.selectedGuildId,
      queue: Array.isArray(payload.queue) ? payload.queue : Array.isArray(payload.tickets) ? payload.tickets : [],
      tickets: Array.isArray(payload.tickets) ? payload.tickets : Array.isArray(payload.queue) ? payload.queue : [],
      total: Number(payload.total || 0),
      unclaimed: Number(payload.unclaimed || 0),
      claimed: Number(payload.claimed || 0),
      staff_id: payload.staff_id || null,
      staff_name: payload.staff_name || null,
    },
    200,
    session
  );
}

async function handleRequest(req: NextRequest) {
  let session: DashboardAuthSession | null = null;

  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);

    if (!guildId) {
      return buildErrorResponse(
        "Select a server before loading the ticket queue.",
        428,
        session,
        { error_code: "selected_server_required", needsServerSelection: true }
      );
    }

    const data = await loadTicketQueue(guildId);

    if (req.nextUrl.searchParams.get("view") === "list") {
      // The full queue API returns two copies of each enriched ticket for
      // older clients. Send just the fields the workspace actually displays.
      const queue = data.rows.map(row => ({
        id: row.id, title: row.title, owner_display_name: row.owner_display_name,
        display_name: row.display_name, username: row.username, category: row.category,
        matched_category_name: row.matched_category_name, status: row.status,
        priority: row.priority, claimed_by_id: row.claimed_by_id, claimed_by: row.claimed_by,
        assigned_to: row.assigned_to, assigned_to_name: row.assigned_to_name,
        claimed_by_name: row.claimed_by_name, is_claimed: row.is_claimed, overdue: row.overdue,
        latest_activity_at: row.latest_activity_at, latest_activity_title: row.latest_activity_title,
        created_at: row.created_at, updated_at: row.updated_at,
      }));
      return dashboardAuthJson({ ok: true, selectedGuildId: guildId, queue, staff_id: session.user.discord_id }, 200, session);
    }

    return buildSuccessResponse(
      {
        selectedGuildId: guildId,
        queue: data.rows,
        tickets: data.rows,
        total: data.total,
        unclaimed: data.unclaimed,
        claimed: data.claimed,
        staff_id: clean(session.user.discord_id) || undefined,
        staff_name: clean(session.user.username) || undefined,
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
