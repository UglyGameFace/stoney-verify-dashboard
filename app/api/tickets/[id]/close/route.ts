import { requireDashboardStaffSession, dashboardAuthErrorJson, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { requestTicketClose } from "@/lib/ticketCloseRoute";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(request: Request, context: { params: { id?: string } }) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const body = await request.json().catch(() => ({}));
    return await requestTicketClose(session, { ticketId: String(context.params.id || "").trim() }, body?.reason);
  } catch (error) {
    return dashboardAuthErrorJson(error, session, 500);
  }
}
