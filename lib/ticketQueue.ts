// Slice 8 fix — the ticket queue's server-side data path.
//
// The /api/tickets/{queue,claimed,unclaimed,my-claimed} routes used to call
// lib/dashboardActions, whose getJson() fetches a RELATIVE url — valid in a
// browser, unusable in a route handler, so the routes could only fail after
// auth. No live UI noticed: the transitional workspace read
// /api/staff/dashboard instead, and the queue table component was already
// unreferenced. The Slice 8 workspace is the first UI to call the queue
// route, so the route now reads the same source the working surfaces use:
// the bot's Supabase tables, exactly like /api/tickets/[id] and
// /api/staff/dashboard do. Response envelopes are unchanged.

import { createServerSupabase } from "@/lib/supabase-server";
import { enrichTicketWithMatchedCategory } from "@/lib/ticketCategoryMatching";

export type TicketQueueRow = Record<string, any>;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function nullable(value: unknown): string | null {
  const text = clean(value);
  return text || null;
}

function lower(value: unknown): string {
  return clean(value).toLowerCase();
}

// Mirrors deriveSlaState in app/api/tickets/[id]/route.ts — the ticket
// row's own sla_deadline decides; keep the two in step if one changes.
function deriveSlaState(ticket: TicketQueueRow) {
  const status = lower(ticket?.status);
  const raw = clean(ticket?.sla_deadline);
  const deadlineMs = raw ? new Date(raw).getTime() : NaN;
  if (status === "closed" || status === "deleted")
    return { sla_status: "closed", overdue: false, minutes_overdue: 0, minutes_until_deadline: 0 };
  if (!Number.isFinite(deadlineMs))
    return { sla_status: "no_deadline", overdue: false, minutes_overdue: 0, minutes_until_deadline: 0 };
  const diffMinutes = Math.floor((deadlineMs - Date.now()) / 60000);
  if (diffMinutes < 0)
    return { sla_status: "overdue", overdue: true, minutes_overdue: Math.abs(diffMinutes), minutes_until_deadline: 0 };
  return { sla_status: "counting_down", overdue: false, minutes_overdue: 0, minutes_until_deadline: diffMinutes };
}

// Mirrors normalizeQueueTicket in lib/dashboardActions.ts so rows served
// here carry the exact fields the queue consumers were built against.
function normalizeQueueRow(ticket: TicketQueueRow): TicketQueueRow {
  const claimedById =
    nullable(ticket?.claimed_by_id) ??
    nullable(ticket?.assigned_to_id) ??
    nullable(ticket?.assigned_to) ??
    nullable(ticket?.claimed_by);

  const status = lower(ticket?.status || ticket?.ticket_status);
  const isClaimed = ticket?.is_claimed === true || status === "claimed" || Boolean(claimedById);
  const isUnclaimed = ticket?.is_unclaimed === true || (status === "open" && !claimedById);
  const sla = deriveSlaState(ticket);

  return {
    ...ticket,
    claimed_by_id: claimedById,
    assigned_to_id: claimedById,
    claimed_by: nullable(ticket?.claimed_by) ?? nullable(ticket?.assigned_to_name) ?? nullable(ticket?.assigned_to) ?? null,
    assigned_to: nullable(ticket?.assigned_to) ?? nullable(ticket?.claimed_by) ?? null,
    status: status || nullable(ticket?.status || ticket?.ticket_status),
    ticket_status: status || nullable(ticket?.ticket_status || ticket?.status),
    is_claimed: isClaimed,
    is_unclaimed: isUnclaimed,
    priority: nullable(ticket?.priority) ?? "medium",
    channel_id: nullable(ticket?.channel_id) ?? nullable(ticket?.discord_thread_id),
    sla_status: sla.sla_status,
    overdue: sla.overdue,
    minutes_overdue: sla.minutes_overdue,
    minutes_until_deadline: sla.minutes_until_deadline,
  };
}

export type TicketQueueData = {
  rows: TicketQueueRow[];
  total: number;
  unclaimed: number;
  claimed: number;
};

/** Active (open + claimed) tickets for a guild, queue-shaped. */
export async function loadTicketQueue(guildId: string): Promise<TicketQueueData> {
  const supabase = createServerSupabase();

  const [ticketsRes, categoriesRes] = await Promise.all([
    supabase.from("tickets").select("*").eq("guild_id", guildId)
      .not("status", "in", "(closed,deleted)").order("updated_at", { ascending: false }).limit(300),
    supabase.from("ticket_categories").select("*").eq("guild_id", guildId),
  ]);

  if (ticketsRes.error) throw new Error(ticketsRes.error.message || "Failed to load tickets.");
  const categories = Array.isArray(categoriesRes.data) ? categoriesRes.data : [];

  const active = (Array.isArray(ticketsRes.data) ? ticketsRes.data : []).filter((ticket: TicketQueueRow) => {
    const status = lower(ticket?.status || ticket?.ticket_status);
    return status !== "closed" && status !== "deleted";
  });

  // Owner display names come from the guild member rows, like the detail
  // route derives them — one bounded lookup for the queue's user ids.
  const userIds = [...new Set(active.map((ticket: TicketQueueRow) => clean(ticket?.user_id)).filter(Boolean))].slice(0, 300);
  const membersById = new Map<string, TicketQueueRow>();
  if (userIds.length) {
    const { data } = await supabase
      .from("guild_members")
      .select("user_id, display_name, nickname, username")
      .eq("guild_id", guildId)
      .in("user_id", userIds);
    for (const member of Array.isArray(data) ? data : []) {
      membersById.set(clean((member as TicketQueueRow)?.user_id), member as TicketQueueRow);
    }
  }

  const rows = active.map((ticket: TicketQueueRow) => {
    const member = membersById.get(clean(ticket?.user_id));
    const ownerName =
      nullable(member?.display_name) ?? nullable(member?.nickname) ?? nullable(member?.username) ?? nullable(ticket?.username);
    const enriched = enrichTicketWithMatchedCategory(ticket, categories) as TicketQueueRow;
    return normalizeQueueRow({
      ...enriched,
      owner_display_name: ownerName,
      display_name: ownerName ?? nullable(ticket?.display_name),
    });
  });

  return {
    rows,
    total: rows.length,
    unclaimed: rows.filter((row) => row.is_unclaimed).length,
    claimed: rows.filter((row) => row.is_claimed).length,
  };
}
