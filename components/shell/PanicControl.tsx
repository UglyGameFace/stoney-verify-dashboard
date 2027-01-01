"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// One panic control for the whole dashboard: the shell's top-bar button,
// the phone's panic icon, the Home quick action and the Protection page
// all drive THIS flow. Panic is a bot_command — the bot runs its own
// engage/lift (channel snapshot + overwrite rewrite + invite pause).
// The dashboard only queues the command, polls it, and re-reads the
// bot-written state from the protection endpoint.

export type PanicInfo = {
  active: boolean;
  engagedAt: string | null;
  engagedBy: string | null;
};

type PanicContextValue = {
  guildId: string;
  panic: PanicInfo | null;
  busy: boolean;
  error: string;
  dialogOpen: boolean;
  openDialog: () => void;
  closeDialog: () => void;
  engage: () => Promise<void>;
  lift: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Increments whenever panic state changes — pages refetch on it. */
  changeNonce: number;
};

const PanicContext = createContext<PanicContextValue | null>(null);

export function usePanic(): PanicContextValue {
  const value = useContext(PanicContext);
  if (!value) throw new Error("usePanic must be used inside PanicProvider");
  return value;
}

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

async function pollCommand(commandId: string, timeoutMs = 90_000): Promise<{ ok: boolean; error: string }> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      const res = await fetch(`/api/bot-commands/${encodeURIComponent(commandId)}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      const status = clean(json?.command?.status || json?.status);
      if (status === "completed") return { ok: true, error: "" };
      if (status === "failed") return { ok: false, error: clean(json?.command?.error || json?.error) || "The bot could not complete that." };
    } catch {
      /* keep polling — a blip is not a failure */
    }
  }
  return { ok: false, error: "The bot did not answer in time. Check the server in Discord, then try again." };
}

export function PanicProvider({ guildId, children, initialPanic }: { guildId: string; children: ReactNode; initialPanic?: PanicInfo | null }) {
  const [panic, setPanic] = useState<PanicInfo | null>(initialPanic ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [changeNonce, setChangeNonce] = useState(0);
  const activeRef = useRef(true);

  const refresh = useCallback(async () => {
    if (!guildId) return;
    try {
      const res = await fetch("/api/dashboard/protection?view=panic", {
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Cache-Control": "no-store" },
      });
      const json = await res.json().catch(() => null);
      if (!activeRef.current || !res.ok || json?.guildId !== guildId || !json.live?.panic) return;
      setPanic({
        active: Boolean(json.live.panic.active),
        engagedAt: json.live.panic.engagedAt || null,
        engagedBy: json.live.panic.engagedBy || null,
      });
    } catch {
      /* state stays as last known; the page surfaces carry their own reads */
    }
  }, [guildId]);

  useEffect(() => {
    if (initialPanic) setPanic(initialPanic);
  }, [initialPanic]);

  useEffect(() => {
    if (!guildId) return;
    activeRef.current = true;
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(onVisible, 30_000);
    return () => {
      activeRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [guildId, refresh]);

  const run = useCallback(
    async (scope: "panic_engage" | "panic_lift") => {
      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/dashboard/protection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ scope, patch: {} }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok || !json?.commandId) throw new Error(json?.error || "Could not reach the bot.");
        const result = await pollCommand(String(json.commandId));
        if (!result.ok) throw new Error(result.error);
        await refresh();
        setChangeNonce((value) => value + 1);
        setDialogOpen(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Panic command failed.");
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  const value: PanicContextValue = {
    guildId,
    panic,
    busy,
    error,
    dialogOpen,
    openDialog: () => {
      setError("");
      setDialogOpen(true);
    },
    closeDialog: () => setDialogOpen(false),
    engage: () => run("panic_engage"),
    lift: () => run("panic_lift"),
    refresh,
    changeNonce,
  };

  return (
    <PanicContext.Provider value={value}>
      {children}
      {dialogOpen ? (
        <div className="ds-dialog-scrim" onClick={() => !busy && setDialogOpen(false)}>
          <div
            className="ds-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ds-panic-title"
            onClick={(event) => event.stopPropagation()}
          >
            {panic?.active ? (
              <>
                <h2 id="ds-panic-title">Panic mode is on</h2>
                <p>
                  The server is locked down — channels are locked and new joins are paused. Ending panic
                  restores every channel permission exactly as it was before.
                </p>
                {error ? <p className="ds-dialog-error">{error}</p> : null}
                <div className="ds-dialog-actions">
                  <button type="button" className="ds-btn" onClick={() => setDialogOpen(false)} disabled={busy}>
                    Keep it on
                  </button>
                  <button type="button" className="ds-btn danger" onClick={() => void value.lift()} disabled={busy}>
                    {busy ? "Working…" : "End panic mode"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="ds-panic-title">Start panic mode?</h2>
                <p>
                  Locks all channels, pauses new joins, and pings staff. You can end it any time from the red
                  banner at the top of the dashboard.
                </p>
                {error ? <p className="ds-dialog-error">{error}</p> : null}
                <div className="ds-dialog-actions">
                  <button type="button" className="ds-btn" onClick={() => setDialogOpen(false)} disabled={busy}>
                    Cancel
                  </button>
                  <button type="button" className="ds-btn danger" onClick={() => void value.engage()} disabled={busy}>
                    {busy ? "Working…" : "Start panic mode"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </PanicContext.Provider>
  );
}

export function PanicBanner() {
  const { panic, lift, busy } = usePanic();
  if (!panic?.active) return null;
  return (
    <div className="ds-panic-banner" role="alert">
      <span className="ds-panic-banner-text">
        <strong>PANIC MODE IS ACTIVE</strong> — server is locked down. New joins paused, channels locked.
      </span>
      <button type="button" className="ds-btn danger" onClick={() => void lift()} disabled={busy}>
        {busy ? "Working…" : "End panic mode"}
      </button>
    </div>
  );
}
