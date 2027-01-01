"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldLeafIcon } from "@/components/shell/icons";

export function MemberShell({ guildId, children, active = "tickets", onTab }) {
  const base = `/dashboard/${encodeURIComponent(guildId)}`;
  const tabs = { home: base, tickets: "/portal", account: `${base}?tab=account` };
  return (
    <div className="ds-shell ds-member">
      <header className="ds-support-header">
        <Link href="/" className="ds-support-brand"><ShieldLeafIcon size={23} /> Dank Shield</Link>
        <Link href="/auth-status" className="ds-btn small">Sign-in settings</Link>
      </header>
      <nav className="ds-support-nav" aria-label="Member dashboard">
        {Object.entries(tabs).map(([tab, href]) => {
          const label = tab[0].toUpperCase() + tab.slice(1);
          const props = { className: "ds-btn", "aria-current": active === tab ? "page" : undefined };
          return onTab
            ? <button key={tab} type="button" {...props} onClick={() => onTab(tab)}>{label}</button>
            : <Link key={tab} prefetch={false} {...props} href={href}>{label}</Link>;
        })}
      </nav>
      <main className="ds-support-body">{children}</main>
    </div>
  );
}

export function ticketStatus(ticket) {
  const status = String(ticket.status || "open").toLowerCase();
  if (status === "claimed") return "With staff";
  if (status === "deleted") return "Deleted";
  if (status === "closed") return "Closed";
  return "Open";
}

export function isCurrent(ticket) {
  return !["closed", "deleted"].includes(String(ticket.status || "").toLowerCase());
}

export function shortDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime())
    ? date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "";
}

export function MemberTickets({ tickets, actions, history = true }) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(5);
  const active = tickets.filter(isCurrent);
  const past = tickets.filter(ticket => !isCurrent(ticket));
  function row(ticket) {
    const label = ticket.title || ticket.matched_category_name || ticket.category || "Support ticket";
    return (
      <article key={ticket.id} className="ds-card ds-support-ticket">
        <Link prefetch={false} href={`/portal/tickets/${encodeURIComponent(ticket.id)}`} className="ds-support-row">
          <div>
            <h2 className="ds-card-title">{label}</h2>
            <span className="ds-support-muted">{ticketStatus(ticket)} · {shortDate(ticket.updated_at || ticket.created_at)}</span>
          </div>
          <span className="ds-support-open">View →</span>
        </Link>
        {actions && <details><summary>More options</summary>{actions(ticket)}</details>}
      </article>
    );
  }
  return (
    <>
      {active.map(row)}
      {history && past.length > 0 && (
        <details className="ds-support-history" onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary>Past tickets ({past.length})</summary>
          {expanded && past.slice(0, limit).map(row)}
          {limit < past.length && (
            <button className="ds-btn" type="button" onClick={() => setLimit(value => value + 5)}>Show more tickets</button>
          )}
        </details>
      )}
    </>
  );
}

// After a create command only read ticket status. Don't re-fetch account,
// activity, verification or join history on every poll.
export async function waitForMemberTicket(guildId, signal) {
  for (let attempt = 0; attempt < 7 && !signal.aborted; attempt++) {
    await new Promise(resolve => setTimeout(resolve, attempt ? 3000 : 1500));
    if (signal.aborted) return null;
    try {
      const response = await fetch("/api/user/dashboard?view=tickets", { cache: "no-store", signal });
      if ([401, 403, 428].includes(response.status)) return null;
      if (!response.ok) continue;
      const data = await response.json();
      if (data.selectedGuildId !== guildId || signal.aborted) return null;
      if (data.openTicket?.id) return data;
    } catch {
      if (signal.aborted) return null;
    }
  }
  return null;
}
