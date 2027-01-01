import Link from "next/link";
import { redirect } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import TicketDetailPane from "@/components/tickets/TicketDetailPane";
import {
  getSession,
  hasDiscordOAuthConfig,
} from "@/lib/auth-server";
import { loginRouteFor } from "@/lib/auth-return";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type TicketPageProps = {
  params: {
    id?: string;
  };
};

function normalizeString(value: unknown): string {
  return String(value || "").trim();
}

function LoginRequiredState() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "#09090b",
        color: "white",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          border: "1px solid rgba(255,255,255,0.08)",
          background: "rgba(255,255,255,0.03)",
          borderRadius: 20,
          padding: 24,
        }}
      >
        <h1 style={{ marginTop: 0 }}>Login Required</h1>
        <p style={{ color: "rgba(255,255,255,0.72)", lineHeight: 1.5 }}>
          Discord login is required to open ticket workspaces.
        </p>
        <p style={{ color: "rgba(255,255,255,0.55)", lineHeight: 1.5 }}>
          OAuth configuration is currently missing or incomplete.
        </p>
      </div>
    </main>
  );
}

export default async function TicketPage({ params }: TicketPageProps) {
  const ticketId = normalizeString(params?.id || "");
  const session = await getSession();

  if (!session) {
    if (hasDiscordOAuthConfig()) {
      redirect(loginRouteFor(`/tickets/${encodeURIComponent(ticketId)}`));
    }

    return <LoginRequiredState />;
  }

  if (!session?.isStaff) {
    redirect("/");
  }

  const guildId = normalizeString(session.authContext?.selected_guild_id || session.authContext?.guild_id);
  if (!guildId) redirect("/servers");
  return (
    <AppShell guildId={guildId}>
      <Link className="ds-btn small ds-back-link" href={`/dashboard/${encodeURIComponent(guildId)}/tickets`}>
        ← Ticket queue
      </Link>
      <TicketDetailPane key={ticketId} ticketId={ticketId} guildId={guildId} />
    </AppShell>
  );
}
