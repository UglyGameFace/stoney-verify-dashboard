"use client";

// Slice 8 — the Tickets workspace, rebuilt inside the revamp shell.
//
// Layout (owner-approved mockup, space dank-shield-dashboard-revamp-design):
// desktop = filter chips + queue table beside the open ticket; phone =
// stacked queue cards, tap a card to work the ticket full-screen, back to
// the queue. The queue's shapes are the mockup's: chips All / Open /
// Waiting on staff / Claimed (+ Mine, a legacy queue view kept so no
// capability is lost), status tags Waiting = gold, Open = lime, Claimed =
// ghost, and the mockup's empty-bucket sentence.
//
// "Waiting on staff" is a real bot signal, not decoration: an unclaimed
// ticket whose SLA has lapsed (the queue payload's `overdue` flag).
//
// Every operation runs through the SAME API routes the legacy workspace
// used — queue: GET /api/tickets/queue; claim: POST /api/tickets/[id]/claim;
// detail: GET /api/tickets/[id] feeding the existing TicketDetailClient
// (reply, claim/unclaim, transfer, notes, transcript, verification actions
// all live in that component and its controls, unchanged).

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TicketDetailClient from "@/components/TicketDetailClient";

type TicketRow = {
  id?: string | null;
  title?: string | null;
  username?: string | null;
  display_name?: string | null;
  owner_display_name?: string | null;
  category?: string | null;
  matched_category_name?: string | null;
  status?: string | null;
  ticket_status?: string | null;
  priority?: string | null;
  claimed_by_id?: string | null;
  assigned_to_id?: string | null;
  claimed_by?: string | null;
  assigned_to?: string | null;
  claimed_by_name?: string | null;
  assigned_to_name?: string | null;
  is_claimed?: boolean | null;
  is_unclaimed?: boolean | null;
  overdue?: boolean | null;
  latest_activity_at?: string | null;
  latest_activity_title?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  [key: string]: unknown;
};

type QueuePayload = {
  ok?: boolean;
  queue?: TicketRow[];
  tickets?: TicketRow[];
  total?: number;
  staff_id?: string | null;
  error?: string;
};

type FilterKey = "all" | "open" | "waiting" | "claimed" | "mine";

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "waiting", label: "Waiting on staff" },
  { key: "claimed", label: "Claimed" },
  { key: "mine", label: "Mine" },
];

function text(value: unknown, fallback = ""): string {
  const out = String(value ?? "").trim();
  return out || fallback;
}

function statusOf(ticket: TicketRow): string {
  return text(ticket.status || ticket.ticket_status, "open").toLowerCase();
}

function claimedById(ticket: TicketRow): string {
  return text(ticket.claimed_by_id || ticket.assigned_to_id || ticket.claimed_by || ticket.assigned_to);
}

function claimedByName(ticket: TicketRow): string {
  return text(ticket.claimed_by_name || ticket.assigned_to_name || ticket.claimed_by || ticket.assigned_to);
}

function isClaimed(ticket: TicketRow): boolean {
  if (typeof ticket.is_claimed === "boolean") return ticket.is_claimed;
  return statusOf(ticket) === "claimed" || Boolean(claimedById(ticket));
}

function isActive(ticket: TicketRow): boolean {
  const status = statusOf(ticket);
  return status !== "closed" && status !== "deleted";
}

/** Mockup buckets: Waiting = unclaimed past its SLA; Open = unclaimed, in SLA. */
function bucketOf(ticket: TicketRow): "open" | "waiting" | "claimed" {
  if (isClaimed(ticket)) return "claimed";
  return ticket.overdue ? "waiting" : "open";
}

function memberName(ticket: TicketRow): string {
  return text(ticket.owner_display_name || ticket.display_name || ticket.username, "Unknown member");
}

function categoryName(ticket: TicketRow): string {
  return text(ticket.matched_category_name || ticket.category, "General");
}

function ticketTitle(ticket: TicketRow): string {
  return text(ticket.title || ticket.latest_activity_title, "No subject saved");
}

function waitLabel(ticket: TicketRow): string {
  const stamp = text(ticket.latest_activity_at || ticket.updated_at || ticket.created_at);
  if (!stamp) return "—";
  const then = new Date(stamp).getTime();
  if (!Number.isFinite(then)) return "—";
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours}h ${String(rest).padStart(2, "0")}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function shortId(ticket: TicketRow): string {
  const id = text(ticket.id);
  if (!id) return "#—";
  return `#${id.length > 10 ? `${id.slice(0, 10)}…` : id}`;
}

function TicketDetailPane({ ticketId }: { ticketId: string }) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError("");
    (async () => {
      try {
        const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}`, {
          method: "GET",
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (cancelled) return;
        if (!res.ok || !json || json.ok === false) {
          throw new Error(text(json?.error, "This ticket could not be loaded."));
        }
        setData(json);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "This ticket could not be loaded.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ticketId, attempt]);

  if (error) {
    return (
      <div className="ds-tix-state">
        <strong>Ticket unavailable</strong>
        <p>{error}</p>
        <button type="button" className="ds-btn" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="ds-tix-state" role="status">
        <strong>Loading ticket…</strong>
        <p>Pulling the thread, notes, and member context.</p>
      </div>
    );
  }
  return <TicketDetailClient key={ticketId} initialData={data as never} ticketId={ticketId} />;
}

export default function TicketsWorkspace({
  guildId,
  initialStaffId = "",
}: {
  guildId: string;
  initialStaffId?: string;
}) {
  const base = `/dashboard/${encodeURIComponent(guildId)}`;
  const [rows, setRows] = useState<TicketRow[]>([]);
  const [staffId, setStaffId] = useState(initialStaffId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [claimingId, setClaimingId] = useState("");
  const hydrated = useRef(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/tickets/queue", {
        method: "GET",
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as QueuePayload | null;
      if (!res.ok || !json || json.ok === false) {
        throw new Error(text(json?.error, "The ticket queue could not be loaded."));
      }
      const list = Array.isArray(json.queue) && json.queue.length ? json.queue : Array.isArray(json.tickets) ? json.tickets : [];
      setRows(list.filter(isActive));
      if (json.staff_id) setStaffId(text(json.staff_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The ticket queue could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  // Deep link: ?t=<ticket id> opens that ticket (used by queue rows and
  // shareable links); the hash form is the pre-Slice-8 nav target.
  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const fromUrl = new URLSearchParams(window.location.search).get("t");
    if (fromUrl) setSelectedId(fromUrl);
  }, []);

  const selectTicket = useCallback((id: string) => {
    setSelectedId(id);
    setNotice("");
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("t", id);
    else url.searchParams.delete("t");
    url.hash = "";
    window.history.replaceState(null, "", url.toString());
  }, []);

  const claimAndOpen = useCallback(
    async (ticket: TicketRow) => {
      const id = text(ticket.id);
      if (!id || claimingId) return;
      setClaimingId(id);
      setNotice("");
      try {
        const res = await fetch(`/api/tickets/${encodeURIComponent(id)}/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) throw new Error(text(json?.error, "Claim failed."));
        await loadQueue();
        selectTicket(id);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "Claim failed.");
      } finally {
        setClaimingId("");
      }
    },
    [claimingId, loadQueue, selectTicket]
  );

  const counts = useMemo(() => {
    const tally: Record<FilterKey, number> = { all: rows.length, open: 0, waiting: 0, claimed: 0, mine: 0 };
    for (const row of rows) {
      tally[bucketOf(row)] += 1;
      if (staffId && claimedById(row) === staffId) tally.mine += 1;
    }
    return tally;
  }, [rows, staffId]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "open" && bucketOf(row) !== "open") return false;
      if (filter === "waiting" && bucketOf(row) !== "waiting") return false;
      if (filter === "claimed" && bucketOf(row) !== "claimed") return false;
      if (filter === "mine" && !(staffId && claimedById(row) === staffId)) return false;
      if (!needle) return true;
      const haystack = [text(row.id), memberName(row), categoryName(row), ticketTitle(row)].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [rows, filter, search, staffId]);

  const selected = rows.find((row) => text(row.id) === selectedId) || null;
  const detailOpen = Boolean(selectedId);

  return (
    <div className="ds-tix">
      <div className="ds-tix-head">
        <div className="ds-tix-head-main">
          <div className="ds-mono">Community</div>
          <h1>Tickets</h1>
          <p className="ds-tix-sub">
            The strongest part of the old dashboard, kept — queue, categories, forms, and transcripts in one place.
          </p>
        </div>
        <div className="ds-tix-head-actions">
          <Link href={`${base}/categories`} className="ds-btn">
            Categories
          </Link>
          <Link href={`${base}/forms`} className="ds-btn">
            Forms
          </Link>
          <button type="button" className="ds-btn" onClick={() => void loadQueue()} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {notice ? (
        <div className="ds-tix-notice" role="alert">
          {notice}
        </div>
      ) : null}

      <div className={`ds-tix-layout${detailOpen ? " has-detail" : ""}`}>
        <section className="ds-tix-queue" aria-label="Ticket queue">
          <div className="ds-tix-tools">
            <div className="ds-search-box ds-tix-search">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search tickets, members, categories…"
                aria-label="Search tickets"
              />
            </div>
            <div className="ds-tix-chips" role="group" aria-label="Filter tickets">
              {FILTERS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`ds-tix-chip${filter === item.key ? " on" : ""}`}
                  onClick={() => setFilter(item.key)}
                  aria-pressed={filter === item.key}
                >
                  {item.label}
                  <span className="ds-tix-chip-count">{counts[item.key]}</span>
                </button>
              ))}
            </div>
          </div>

          {error ? (
            <div className="ds-tix-state">
              <strong>Queue unavailable</strong>
              <p>{error}</p>
              <button type="button" className="ds-btn" onClick={() => void loadQueue()}>
                Retry
              </button>
            </div>
          ) : loading && !rows.length ? (
            <div className="ds-tix-state" role="status">
              <strong>Loading the queue…</strong>
              <p>Pulling this server&apos;s active tickets.</p>
            </div>
          ) : visible.length === 0 ? (
            <div className="ds-tix-state">
              <strong>{search.trim() ? "No tickets match the current search and filter settings." : "Nothing in this bucket right now."}</strong>
              <p>
                {search.trim()
                  ? "Try a different search, or clear it to see the whole bucket."
                  : "New tickets land here the moment a member opens one."}
              </p>
            </div>
          ) : (
            <>
              <div className="ds-tix-table-head" aria-hidden="true">
                <span>Ticket</span>
                <span>Member</span>
                <span>Category</span>
                <span>Waiting</span>
                <span>Status</span>
                <span />
              </div>
              <div className="ds-tix-rows">
                {visible.map((row) => {
                  const id = text(row.id);
                  const bucket = bucketOf(row);
                  const claimed = bucket === "claimed";
                  const isSelected = id === selectedId;
                  return (
                    <div
                      key={id}
                      className={`ds-tix-row${isSelected ? " selected" : ""}`}
                      onClick={() => selectTicket(id)}
                    >
                      <div className="ds-tix-cell-main">
                        <span className="ds-tix-id">{shortId(row)}</span>
                        <span className="ds-tix-title">{ticketTitle(row)}</span>
                        {text(row.priority) && text(row.priority) !== "medium" ? (
                          <span className="ds-tix-priority">{text(row.priority)} priority</span>
                        ) : null}
                      </div>
                      <div className="ds-tix-cell-member">{memberName(row)}</div>
                      <div className="ds-tix-cell-cat">
                        <span className="ds-tag">{categoryName(row)}</span>
                      </div>
                      <div className="ds-tix-cell-wait">{waitLabel(row)}</div>
                      <div className="ds-tix-cell-status">
                        {bucket === "waiting" ? (
                          <span className="ds-tag warn">Waiting {waitLabel(row)}</span>
                        ) : bucket === "open" ? (
                          <span className="ds-tag on">Open</span>
                        ) : (
                          <span className="ds-tag">Claimed{claimedByName(row) ? ` · ${claimedByName(row)}` : ""}</span>
                        )}
                      </div>
                      <div className="ds-tix-cell-line">
                        {memberName(row)} — {ticketTitle(row)}
                      </div>
                      <div className="ds-tix-cell-action">
                        {claimed ? (
                          <button
                            type="button"
                            className="ds-btn small"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectTicket(id);
                            }}
                          >
                            Open thread
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="ds-btn small primary"
                            disabled={claimingId === id}
                            onClick={(event) => {
                              event.stopPropagation();
                              void claimAndOpen(row);
                            }}
                          >
                            {claimingId === id ? "Claiming…" : "Claim & open"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <p className="ds-tix-foot">
            Claiming a ticket assigns it to you and opens the thread. Closing asks for a reason and saves the
            transcript automatically.
          </p>
        </section>

        <section className="ds-tix-detail" aria-label="Open ticket">
          {detailOpen ? (
            <>
              <div className="ds-tix-backbar">
                <button type="button" className="ds-btn small" onClick={() => selectTicket("")}>
                  ← Back to queue
                </button>
                <span className="ds-tix-backbar-id">{selected ? shortId(selected) : `#${selectedId}`}</span>
                <Link href={`/tickets/${encodeURIComponent(selectedId)}`} className="ds-btn small">
                  Full page
                </Link>
              </div>
              <TicketDetailPane ticketId={selectedId} />
            </>
          ) : (
            <div className="ds-tix-state ds-tix-state-idle">
              <strong>Pick a ticket to work it</strong>
              <p>
                The thread, member context, internal notes, and staff actions open here — claim, reply, transfer,
                close with transcript, and verification actions, all through the same routes the old workspace
                used.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
