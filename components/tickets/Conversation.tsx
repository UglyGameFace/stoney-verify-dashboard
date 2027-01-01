"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Keep the newest messages and composer together. Only mount older media
// on demand and preserve the reader's place when adding history above it.
export default function Conversation<T>({ messages, render, empty }: {
  messages: T[];
  render: (message: T, index: number) => ReactNode;
  empty: ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(20);
  const pinned = useRef(true);
  const previousHeight = useRef<number | null>(null);
  const start = Math.max(messages.length - limit, 0);

  useEffect(() => {
    const box = pane.current;
    if (!box) return;
    if (previousHeight.current !== null) {
      box.scrollTop += box.scrollHeight - previousHeight.current;
      previousHeight.current = null;
    } else if (pinned.current) {
      box.scrollTop = box.scrollHeight;
    }
  }, [messages, limit]);

  return (
    <div
      ref={pane}
      role="region"
      aria-label="Conversation"
      tabIndex={0}
      className="ds-conversation"
      onScroll={event => {
        const box = event.currentTarget;
        pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      }}
    >
      {start > 0 && (
        <button type="button" className="ds-btn" onClick={() => {
          previousHeight.current = pane.current?.scrollHeight ?? null;
          setLimit(value => value + 20);
        }}>
          Show earlier messages ({start})
        </button>
      )}
      {messages.length === 0 ? empty : messages.slice(start).map((message, index) => render(message, start + index))}
    </div>
  );
}
