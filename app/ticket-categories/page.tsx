import { redirect } from "next/navigation";
import { getDashboardAuthSession } from "@/lib/dashboard-auth";

// Slice 8 — the legacy duplicate of the guild-scoped Categories page is
// gone. This route now redirects into the one Categories surface (inside
// the Tickets area of the selected server); with no server selected it
// goes to the picker, which handles sign-in and selection.

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LegacyTicketCategoriesPage() {
  const session = await getDashboardAuthSession().catch(() => null);
  const guildId = String(session?.selectedGuildId || "").trim();
  redirect(guildId ? `/dashboard/${encodeURIComponent(guildId)}/categories` : "/servers");
}
