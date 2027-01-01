import { createHash } from "node:crypto";
import { createServerSupabase } from "@/lib/supabase-server";
import { queueCloseTicket } from "@/lib/botCommands";
import { dashboardAuthJson, type DashboardAuthSession } from "@/lib/dashboard-auth";

type TicketSelector = { ticketId: string } | { channelId: string };

function clean(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

/** The Discord worker, not the web route, owns the close lifecycle. */
export async function requestTicketClose(
  session: DashboardAuthSession,
  selector: TicketSelector,
  rawReason: unknown
) {
  const guildId = clean(session.selectedGuildId);
  const actorId = clean(session.user?.discord_id || session.user?.id || session.discordUser?.id);
  const json = (payload: Record<string, unknown>, status: number) => dashboardAuthJson(payload, status, session);
  if (!guildId) return json({ error: "Select a server before closing a ticket.", error_code: "selected_server_required" }, 428);
  if (!actorId) return json({ error: "Missing staff identity." }, 401);

  const sb = createServerSupabase();
  let query = sb.from("tickets").select("id,guild_id,status,channel_id,discord_thread_id").eq("guild_id", guildId);
  if ("ticketId" in selector) {
    if (!selector.ticketId) return json({ error: "Missing ticket id." }, 400);
    query = query.eq("id", selector.ticketId);
  } else {
    if (!/^\d+$/.test(selector.channelId)) return json({ error: "Invalid ticket channel id." }, 400);
    query = query.or(`channel_id.eq.${selector.channelId},discord_thread_id.eq.${selector.channelId}`);
  }

  const { data: ticket, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  if (!ticket) return json({ error: "Ticket not found." }, 404);
  const status = clean(ticket.status).toLowerCase();
  if (status === "deleted") return json({ error: "Cannot close a deleted ticket." }, 409);
  const channelId = clean(ticket.channel_id || ticket.discord_thread_id);
  if (!channelId) return json({ error: "This ticket has no Discord channel to close." }, 409);

  // A previous request may still be waiting for the bot, particularly during
  // a hosting outage. Reuse it instead of creating a second pending action.
  const { data: latest, error: pendingError } = await sb.from("bot_commands")
    .select("*").eq("guild_id", guildId).eq("action", "close_ticket")
    .contains("payload", { channel_id: channelId })
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (pendingError) throw new Error(pendingError.message);
  if (latest && ["pending", "processing"].includes(latest.status)) return json({ ok: true, queued: true, command: latest, reused: true }, 202);
  // Do not imply a Discord-side close happened merely because an old web
  // route marked the row closed. Historical mismatches require reconciliation.
  if (status === "closed") return json({ error: "The ticket record is already closed. Verify or reconcile the Discord channel before retrying." }, 409);
  const reason = clean(rawReason).replace(/\r\n?/g, "\n") || "Closed by staff";
  // Stable per attempt, even when two requests arrive before either sees
  // an inserted row. A terminal attempt permits a fresh subsequent attempt.
  const hash = createHash("sha256").update(JSON.stringify(["close_ticket", guildId, channelId, latest?.id || "initial"])).digest("hex");
  const commandId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const command = await queueCloseTicket({ guildId, channelId, reason, staffId: actorId, requestedBy: actorId, commandId });
  return json({ ok: true, queued: true, command }, 202);
}
