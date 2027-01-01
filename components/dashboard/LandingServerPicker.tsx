"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

// The no-server-selected landing, per the approved mockup's Servers
// design: his manageable servers are tappable cards right here — one
// tap selects (POST /api/servers, the same flow the Servers page uses)
// and enters. If the server payload already carries a valid selection
// (manageable + bot installed), the picker auto-enters it once: the
// picker is for first-run and switching, not a toll booth.

type ServerRow = {
  id?: string | null;
  name?: string | null;
  icon_url?: string | null;
  owner?: boolean | null;
  bot_installed?: boolean | null;
  bot_install_state?: string | null;
  bot_invite_url?: string | null;
  selected?: boolean | null;
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function initials(name: string): string {
  const words = clean(name).split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return words.slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("");
}

function dashboardHref(guildId: string): string {
  return `/dashboard/${encodeURIComponent(guildId)}`;
}

export default function LandingServerPicker() {
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingId, setSavingId] = useState("");
  const [message, setMessage] = useState("");
  const autoEnteredRef = useRef(false);
  const activeRef = useRef(true);

  async function selectServer(server: ServerRow) {
    const id = clean(server.id);
    if (!id) return;
    const installed = Boolean(server.bot_installed) || clean(server.bot_install_state) === "installed";
    if (!installed) {
      const inviteUrl = clean(server.bot_invite_url);
      if (inviteUrl) {
        window.location.href = inviteUrl;
        return;
      }
      setActionError("Dank Shield is not installed in that server yet. Invite the bot there first, then refresh this page.");
      return;
    }
    if (server.selected) {
      window.location.href = dashboardHref(id);
      return;
    }
    setSavingId(id);
    setActionError("");
    try {
      const res = await fetch("/api/servers", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        body: JSON.stringify({ guild_id: id }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; bot_invite_url?: string } | null;
      if (!res.ok || json?.error) {
        const inviteUrl = clean(json?.bot_invite_url);
        if (inviteUrl) {
          window.location.href = inviteUrl;
          return;
        }
        throw new Error(json?.error || "That server could not be selected right now.");
      }
      setMessage(`${clean(server.name) || "Server"} selected — opening it…`);
      window.location.href = dashboardHref(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "That server could not be selected right now.");
    } finally {
      setSavingId("");
    }
  }

  const load = useCallback(async (isRetry: boolean) => {
    if (isRetry) setRetrying(true);
    else setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/servers", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Cache-Control": "no-store" },
      });
      const json = (await res.json().catch(() => null)) as {
        servers?: ServerRow[] | null;
        selectedGuildId?: string | null;
        error?: string;
        cached?: boolean;
        botCheckError?: string | null;
      } | null;
      if (!activeRef.current) return;
      if (!res.ok || !json) {
        setError(json?.error || "Your servers could not be loaded right now.");
        return;
      }
      const rows = Array.isArray(json.servers) ? json.servers : [];
      setServers(rows);
      // The route serves the last verified list when Discord rate-limits
      // the live check — say so, instead of pretending it's fresh.
      setNotice(
        json.cached
          ? "Discord is rate limiting fresh checks right now, so this is your last verified server list. Everything here still opens."
          : ""
      );
      // Auto-enter a still-valid prior selection exactly once.
      const selectedId = clean(json.selectedGuildId);
      const selectedRow = rows.find((row) => clean(row.id) === selectedId && (row.bot_installed || clean(row.bot_install_state) === "installed"));
      if (selectedRow && !autoEnteredRef.current) {
        autoEnteredRef.current = true;
        window.location.href = dashboardHref(clean(selectedRow.id));
      }
    } catch {
      if (activeRef.current) setError("Your servers could not be loaded right now.");
    } finally {
      if (activeRef.current) {
        setLoading(false);
        setRetrying(false);
      }
    }
  }, []);

  useEffect(() => {
    activeRef.current = true;
    void load(false);
    return () => {
      activeRef.current = false;
    };
  }, [load]);

  return (
    <div className="ds-landing">
      <div className="ds-page-head">
        <div className="ds-mono">Dashboard</div>
        <h1>Choose your server</h1>
        <p>You are signed in. Pick the Discord server Dank Shield should manage — one tap and you&apos;re in.</p>
      </div>

      {error ? (
        <div className="ds-landing-error" role="alert">
          <p className="ds-landing-error-title">Your servers couldn&apos;t load</p>
          <p className="ds-landing-error-cause">{error}</p>
          <p className="ds-landing-error-cause">
            This is usually Discord rate limiting the dashboard for a few seconds — it clears on its own, and your
            sign-in is fine.
          </p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn primary" onClick={() => void load(true)} disabled={retrying}>
              {retrying ? "Trying again…" : "Retry"}
            </button>
            <Link href="/auth-status" className="ds-btn">
              View Account
            </Link>
          </div>
        </div>
      ) : null}
      {actionError ? (
        <p className="ds-landing-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? <p className="ds-landing-note">{notice}</p> : null}
      {message ? <p className="ds-landing-note">{message}</p> : null}

      {loading ? (
        <p className="ds-landing-note">Loading your servers…</p>
      ) : servers.length === 0 && !error ? (
        <div>
          <p className="ds-landing-note">
            No servers you can manage were found for this Discord account. If you just installed Dank Shield,
            give it a moment, then try again.
          </p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn" onClick={() => void load(true)} disabled={retrying}>
              {retrying ? "Trying again…" : "Try again"}
            </button>
          </div>
        </div>
      ) : servers.length === 0 ? null : (
        <div className="ds-server-grid">
          {servers.map((server) => {
            const id = clean(server.id);
            const name = clean(server.name) || "Unknown Server";
            const installed = Boolean(server.bot_installed) || clean(server.bot_install_state) === "installed";
            return (
              <button
                key={id}
                type="button"
                className="ds-server-pick"
                disabled={savingId === id}
                onClick={() => void selectServer(server)}
              >
                <span className="ds-server-pick-icon">
                  {server.icon_url ? <img src={server.icon_url} alt="" /> : initials(name)}
                </span>
                <span className="ds-server-pick-copy">
                  <span className="ds-server-pick-name">{name}</span>
                  <span className="ds-server-pick-sub">
                    {savingId === id
                      ? "Opening…"
                      : installed
                        ? server.selected
                          ? "Bot installed · your current server"
                          : "Bot installed · ready"
                        : "Bot not installed — tap to invite"}
                  </span>
                </span>
                {server.owner ? <span className="ds-tag on">Owner</span> : installed ? <span className="ds-tag">Manage</span> : <span className="ds-tag warn">Invite</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="ds-landing-foot">
        <Link href="/auth-status" className="ds-btn">
          View Account
        </Link>
      </div>
    </div>
  );
}
