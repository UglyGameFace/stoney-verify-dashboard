import { redirect } from "next/navigation";
import { getDashboardAuthSession } from "@/lib/dashboard-auth";

// Slice 8 — the legacy duplicate of the guild-scoped Forms page is gone.
// This route now redirects into the one Forms surface (inside the Tickets
// area of the selected server); with no server selected it goes to the
// picker, which handles sign-in and selection.

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LegacyTicketFormsPage() {
  const session = await getDashboardAuthSession().catch(() => null);
  const guildId = String(session?.selectedGuildId || "").trim();
  redirect(guildId ? `/dashboard/${encodeURIComponent(guildId)}/forms` : "/servers");
}
