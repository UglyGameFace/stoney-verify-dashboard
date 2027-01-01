import { NextRequest } from "next/server";
import { requireDashboardStaffSession, dashboardAuthErrorJson, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { parseRouteBody, readString } from "@/lib/ticketActionRoute";
import { requestTicketClose } from "@/lib/ticketCloseRoute";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const body = await parseRouteBody(req);
    return await requestTicketClose(session, { channelId: readString(body, ["channelId", "channel_id"]) }, body.reason);
  } catch (error) {
    return dashboardAuthErrorJson(error, session, 500);
  }
}
