import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth-server";
import { loginRouteFor } from "@/lib/auth-return";
import { getSelectedGuildId } from "@/lib/guild-selection";
import { readMemberTickets } from "@/lib/userDashboard";

import MemberPortalClient from "@/components/MemberPortalClient";

export const dynamic = "force-dynamic";

function clean(value) {
  return String(value ?? "").trim();
}

export default async function PortalPage() {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect(loginRouteFor("/portal"));
  }

  const guildId = clean(getSelectedGuildId());
  if (!guildId) {
    redirect("/servers");
  }

  const { recentTickets } = await readMemberTickets(guildId, session.user.id, null);
  return <MemberPortalClient key={guildId} selectedGuildId={guildId} initialTickets={recentTickets} />;
}
