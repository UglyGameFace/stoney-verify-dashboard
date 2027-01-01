"use client";

// Queue and chat share the desktop workspace. On small screens they
// take turns, preserving the queue filters and the scroll position.
// Waiting means the ticket is unclaimed and past its SLA.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TicketDetailPane from "./TicketDetailPane";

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
  selectedGuildId?: string;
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
  const queueScroll = useRef(0);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/tickets/queue?view=list", {
        method: "GET",
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as QueuePayload | null;
      if (!res.ok || !json || json.ok === false) {
        throw new Error(text(json?.error, "The ticket queue could not be loaded."));
      }
      if (json.selectedGuildId !== guildId) throw new Error("Select this server again to open its queue.");
      const list = Array.isArray(json.queue) && json.queue.length ? json.queue : Array.isArray(json.tickets) ? json.tickets : [];
      setRows(list.filter(isActive));
      if (json.staff_id) setStaffId(text(json.staff_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The ticket queue could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [guildId]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  // Deep link: ?t=<ticket id> opens that ticket (used by queue rows and
  // shareable links); the hash form is the pre-Slice-8 nav target.
  useEffect(() => {
    const sync = () => setSelectedId(new URLSearchParams(window.location.search).get("t") || "");
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const selectTicket = useCallback((id: string) => {
    if (id) queueScroll.current = window.scrollY;
    setSelectedId(id);
    requestAnimationFrame(() => window.scrollTo({ top: id ? 0 : queueScroll.current, behavior: "instant" }));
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
    <div className={detailOpen ? "ds-tix viewing-ticket" : "ds-tix"}>
      <div className="ds-tix-head">
        <div className="ds-tix-head-main">
          <h1>Tickets</h1>
        </div>
        <div className="ds-tix-head-actions">
          <Link prefetch={false} href={`${base}/categories`} className="ds-btn">
            Categories
          </Link>
          <Link prefetch={false} href={`${base}/forms`} className="ds-btn">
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
                    >
                      <div className="ds-tix-cell-main">
                        <span className="ds-tix-id">{shortId(row)}</span>
                        <span className="ds-tix-priority">{categoryName(row)}</span>
                        {text(row.priority) && text(row.priority) !== "medium" ? (
                          <span className="ds-tix-priority">{text(row.priority)} priority</span>
                        ) : null}
                      </div>
                      <div className="ds-tix-cell-status">
                        {bucket === "waiting" ? (
                          <span className="ds-tag warn">Waiting {waitLabel(row)}</span>
                        ) : bucket === "open" ? (
                          <span className="ds-tag on">Open · {waitLabel(row)}</span>
                        ) : (
                          <span className="ds-tag">Claimed{claimedByName(row) ? ` · ${claimedByName(row)}` : ""}</span>
                        )}
                      </div>
                      <button type="button" className="ds-tix-cell-line" onClick={() => selectTicket(id)}>
                        <strong>{memberName(row)}</strong> · {ticketTitle(row)}
                      </button>
                      <div className="ds-tix-cell-action">
                        <button type="button" className="ds-btn small" onClick={() => selectTicket(id)}>View</button>
                        {!claimed && (
                          <button type="button" className="ds-btn small primary" disabled={Boolean(claimingId)}
                            onClick={() => void claimAndOpen(row)}>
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
        </section>

        <section className="ds-tix-detail" aria-label="Open ticket">
          {detailOpen ? (
            <>
              <div className="ds-tix-backbar">
                <button type="button" className="ds-btn small" onClick={() => selectTicket("")}>
                  ← Back to queue
                </button>
                <span className="ds-tix-backbar-id">{selected ? shortId(selected) : shortId({ id: selectedId })}</span>
                <Link prefetch={false} href={`/tickets/${encodeURIComponent(selectedId)}`} className="ds-btn small">
                  Full page
                </Link>
              </div>
              <TicketDetailPane key={selectedId} ticketId={selectedId} guildId={guildId} />
            </>
          ) : (
            <div className="ds-tix-state ds-tix-state-idle">
              <strong>Choose a ticket to read and reply.</strong>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
