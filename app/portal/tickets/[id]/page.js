import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth-server";
import { loginRouteFor } from "@/lib/auth-return";
import { getSelectedGuildId } from "@/lib/guild-selection";
import { createServerSupabase } from "@/lib/supabase-server";
import MemberTicketThreadClient from "@/components/MemberTicketThreadClient";
import AppShell from "@/components/shell/AppShell";

export const dynamic = "force-dynamic";

function safeText(value) {
  return String(value ?? "").trim();
}

function normalizeMessage(row) {
  return {
    id: row?.id || "",
    ticket_id: row?.ticket_id || "",
    author_id: row?.author_id || "",
    author_name: row?.author_name || "Unknown",
    content: row?.content || "",
    message_type: row?.message_type || "staff",
    created_at: row?.created_at || null,
    attachments: Array.isArray(row?.attachments) ? row.attachments : [],
  };
}

function normalizeTicket(row) {
  return {
    ...row,
    title: row?.title || "Support Ticket",
    category: row?.category || "support",
    status: row?.status || "open",
    priority: row?.priority || "medium",
    username: row?.username || "Unknown User",
    transcript_url: row?.transcript_url || null,
    transcript_message_id: row?.transcript_message_id || null,
    transcript_channel_id: row?.transcript_channel_id || null,
    channel_id: row?.channel_id || row?.discord_thread_id || null,
    closed_reason: row?.closed_reason || null,
  };
}

async function getPortalTicketData(ticketId, userId, guildId) {
  const supabase = createServerSupabase();

  const { data: ticket, error: ticketError } = await supabase
    .from("tickets")
    .select("*")
    .eq("id", ticketId)
    .eq("guild_id", guildId)
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();

  if (ticketError) {
    throw new Error(ticketError.message);
  }

  if (!ticket) {
    return null;
  }

  const { data: messages, error: messagesError } = await supabase
    .from("ticket_messages")
    .select("*")
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: true });

  if (messagesError) {
    throw new Error(messagesError.message);
  }

  return {
    ticket: normalizeTicket(ticket),
    messages: (messages || []).map(normalizeMessage),
  };
}

export default async function PortalTicketThreadPage({ params }) {
  const session = await getSession();
  const ticketId = typeof params?.id === "string" ? params.id.trim() : "";

  if (!ticketId) {
    notFound();
  }

  if (!session?.user?.id) {
    redirect(loginRouteFor(`/portal/tickets/${encodeURIComponent(ticketId)}`));
  }

  const guildId = safeText(getSelectedGuildId());
  if (!guildId) {
    redirect("/servers");
  }

  const data = await getPortalTicketData(ticketId, session.user.id, guildId);

  if (!data?.ticket) {
    notFound();
  }

  // Slice 10 — the member ticket thread renders in the revamp shell with
  // a design-system header, replacing the one-off inline gradient chrome.
  return (
    <AppShell guildId={guildId}>
      <div className="ds-page-head">
        <div className="ds-mono">Your tickets</div>
        <h1>Ticket thread</h1>
        <p>
          <Link href="/portal" className="ds-btn">
            ← Back to your tickets
          </Link>
        </p>
      </div>
      <MemberTicketThreadClient
        user={session.user}
        ticket={data.ticket}
        initialMessages={data.messages}
      />
    </AppShell>
  );
}
