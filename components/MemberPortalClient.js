"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MemberShell, MemberTickets, isCurrent, waitForMemberTicket } from "@/components/tickets/MemberSupport";

export default function MemberPortalClient({ selectedGuildId, initialTickets }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState("");
  const active = initialTickets.some(isCurrent);

  useEffect(() => {
    if (active || !queued) return;
    const controller = new AbortController();
    waitForMemberTicket(selectedGuildId, controller.signal).then(data => {
      if (data && !controller.signal.aborted) router.refresh();
    });
    return () => controller.abort();
  }, [queued, active, router, selectedGuildId]);

  async function createTicket() {
    setPending(true);
    setError("");
    try {
      const res = await fetch("/api/portal/tickets/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "support", priority: "medium" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Could not open a ticket.");
      if (json.alreadyExists && json.ticket?.id) {
        router.push(`/portal/tickets/${encodeURIComponent(json.ticket.id)}`);
      } else {
        setQueued(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open a ticket.");
    } finally {
      setPending(false);
    }
  }

  return (
    <MemberShell guildId={selectedGuildId}>
      <div className="ds-support-row">
        <h1>My tickets</h1>
        <button type="button" className="ds-btn small" onClick={() => router.refresh()}>Refresh</button>
      </div>
      {error && <div role="alert">{error}</div>}
      {!active && (queued
        ? <p role="status">Request sent. Refresh to check for your ticket.</p>
        : <button className="ds-btn primary" onClick={createTicket} disabled={pending}>
            {pending ? "Opening…" : "Open a support ticket"}
          </button>)}
      <MemberTickets tickets={initialTickets} />
    </MemberShell>
  );
}
