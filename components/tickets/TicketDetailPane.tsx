"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const TicketDetailClient = dynamic(() => import("@/components/TicketDetailClient"), {
  loading: () => <div className="ds-tix-state" role="status">Opening conversation…</div>,
});

export default function TicketDetailPane({ ticketId, guildId }: { ticketId: string; guildId: string }) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    (async () => {
      try {
        const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}`, {
          signal: controller.signal,
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (controller.signal.aborted) return;
        if (!res.ok || !json || json.ok === false) {
          throw new Error(String(json?.error || "This ticket could not be loaded."));
        }
        if (json.selectedGuildId !== guildId) throw new Error("The selected server changed. Please reopen this ticket.");
        setData(json);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "This ticket could not be loaded.");
      }
    })();
    return () => {
      controller.abort();
    };
  }, [ticketId, guildId, attempt]);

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
      </div>
    );
  }
  return <TicketDetailClient key={ticketId} initialData={data} ticketId={ticketId} />;
}
