import { dashboardAuthJson, dashboardAuthErrorJson, requireDashboardStaffSession, type DashboardAuthSession } from "@/lib/dashboard-auth";
import { dashboardSummary } from "@/lib/dashboardSummary";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    if (!session.selectedGuildId || session.selectedGuildId !== new URL(request.url).searchParams.get("guildId")) {
      return dashboardAuthJson({ ok: false, error: "Select this server first." }, 409, session);
    }
    return dashboardAuthJson(await dashboardSummary(session), 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
