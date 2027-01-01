"use client";

import { useState } from "react";
import Conversation from "@/components/tickets/Conversation";
import { shortDate, ticketStatus } from "@/components/tickets/MemberSupport";

function Bubble({ message, userId }) {
  const mine = String(message.author_id) === String(userId);
  return (
    <article className={mine ? "ds-bubble mine" : "ds-bubble"}>
      <div className="ds-support-muted">
        <strong>{mine ? "You" : message.author_name || "Staff"}</strong>
        {" · "}{new Date(message.created_at).toLocaleString("en-US", {
          month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC",
        })} UTC
      </div>
      {message.content && <div className="ds-bubble-body">{message.content}</div>}
      {Array.isArray(message.attachments) && message.attachments.map((file, index) => {
        const url = file?.url || file?.proxy_url || file?.href || file;
        if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return null;
        return (
          <a key={index} className="ds-support-open" href={url} target="_blank" rel="noreferrer">
            {file.filename || file.name || `Attachment ${index + 1}`}
          </a>
        );
      })}
    </article>
  );
}

export default function MemberTicketThreadClient({ userId, ticket, initialMessages }) {
  const [messages, setMessages] = useState(initialMessages);
  const [status, setStatus] = useState(ticketStatus(ticket));
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const closed = status === "Closed";
  const deleted = status === "Deleted";

  async function submitReply(event) {
    event.preventDefault();
    if (!reply.trim() || sending || deleted) return;
    setSending(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/portal/tickets/${encodeURIComponent(ticket.id)}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: reply.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.message) throw new Error(json.error || "Could not send your reply.");
      setMessages(prev => [...prev, json.message]);
      setReply("");
      if (json.reopened) setStatus("Open");
      setNotice(json.reopened ? "Ticket reopened and reply sent." : "Reply sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your reply.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div className="ds-support-row">
        <h1 className="ds-thread-title">{ticket.title || "Support ticket"}</h1>
        <span className="ds-tag">{status}</span>
      </div>
      <Conversation messages={messages}
        empty={<p>{ticket.initial_message || "No messages yet."}</p>}
        render={message => <Bubble key={message.id} message={message} userId={userId} />}
      />
      {deleted ? <p>This ticket was deleted. Replies are off.</p> : (
        <form onSubmit={submitReply} className="ds-compose">
          <textarea rows={2} maxLength={4000} placeholder="Reply to staff…" aria-label="Reply to staff"
            value={reply} disabled={sending} onChange={event => setReply(event.target.value)} />
          <button className="ds-btn primary" disabled={sending || !reply.trim()}>
            {sending ? "Sending…" : closed ? "Reopen & send" : "Send"}
          </button>
        </form>
      )}
      {error && <div role="alert">{error}</div>}
      {notice && <div role="status">{notice}</div>}
      <details>
        <summary>Ticket details</summary>
        <p>{ticket.title}</p>
        <p>{ticket.category} · {ticket.priority} priority · Opened {shortDate(ticket.created_at)}</p>
        {closed && ticket.closed_reason && <p>Closed because {ticket.closed_reason}</p>}
        <p>Ticket ID {ticket.id}</p>
        {ticket.transcript_url && <a className="ds-btn" href={ticket.transcript_url} target="_blank" rel="noreferrer">Open transcript</a>}
      </details>
    </>
  );
}
