import { NextRequest } from "next/server";
import { getBotCommand } from "@/lib/botCommands";
import { requireDashboardStaffSession, dashboardAuthJson, dashboardAuthErrorJson, type DashboardAuthSession } from "@/lib/dashboard-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_req: NextRequest, context: { params: { id: string } }) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const commandId = String(context.params.id || "").trim();
    if (!commandId) return dashboardAuthJson({ error: "Missing command id" }, 400, session);
    const command = await getBotCommand(commandId);
    if (!command || command.guild_id !== session.selectedGuildId) {
      return dashboardAuthJson({ error: "Command not found" }, 404, session);
    }
    return dashboardAuthJson({ ok: true, command }, 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session, 500);
  }
}
