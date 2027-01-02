"use client";

import { useCallback, useEffect, useState } from "react";
import type { GuildChannelOption, GuildRoleOption } from "@/lib/levelingLive";
import type { ServerSettings, ServerSettingsSnapshot } from "@/lib/serverSettingsLive";

// Server Settings → Server basics (the mockup's Server card, wired).
// The staff role and the modlog channel live in the bot's guild
// config, so reads and writes go through the bot
// (server_settings_snapshot / server_settings_update commands) and
// every save is verified by the bot's read-back before this card
// says "Saved". Saving is manager-only — the API refuses it and the
// button stays disabled here for anyone else.

type LoadState = "loading" | "ready" | "unavailable";
type SaveStatus = { kind: "saved" | "error"; text: string } | null;

export default function ServerBasicsClient() {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<ServerSettingsSnapshot | null>(null);
  const [roles, setRoles] = useState<GuildRoleOption[]>([]);
  const [channels, setChannels] = useState<GuildChannelOption[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [draft, setDraft] = useState<{ staffRoleId: string; modlogChannelId: string }>({
    staffRoleId: "",
    modlogChannelId: "",
  });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(null);

  const seed = useCallback((settings: ServerSettings) => {
    setDraft({
      staffRoleId: settings.staffRoleId || "",
      modlogChannelId: settings.modlogChannelId || "",
    });
  }, []);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/server-settings", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: ServerSettingsSnapshot;
        roles?: GuildRoleOption[];
        channels?: GuildChannelOption[];
        canManage?: boolean;
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The server settings could not be loaded.");
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setRoles(json.roles || []);
      setChannels(json.channels || []);
      setCanManage(json.canManage === true);
      seed(json.snapshot.settings);
      setState("ready");
    } catch {
      setError("The server settings could not be loaded.");
      setState("unavailable");
    }
  }, [seed]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async () => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/dashboard/server-settings", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patch: {
            staff_role_id: draft.staffRoleId || null,
            modlog_channel_id: draft.modlogChannelId || null,
          },
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        settings?: ServerSettings;
      } | null;
      if (json?.settings) {
        const next = json.settings;
        setSnapshot((prev) => (prev ? { ...prev, settings: next } : prev));
        seed(next);
      }
      if (res.ok && json?.ok) {
        setStatus({ kind: "saved", text: "Saved — the bot read it back and it matches." });
      } else {
        setStatus({ kind: "error", text: json?.error || "The save failed. Nothing was claimed." });
      }
    } catch {
      setStatus({ kind: "error", text: "The save could not reach the server. Try again." });
    } finally {
      setSaving(false);
    }
  }, [draft, seed]);

  if (state === "loading") {
    return (
      <section className="ds-card" aria-label="Server basics" style={{ marginBottom: 16 }}>
        <p className="ds-landing-note" role="status">
          <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s basic wiring…
        </p>
      </section>
    );
  }

  if (state === "unavailable" || !snapshot) {
    return (
      <section className="ds-card" aria-label="Server basics" style={{ marginBottom: 16 }}>
        <div className="ds-landing-error" role="alert">
          <p className="ds-landing-error-title">Server basics couldn&apos;t load</p>
          <p className="ds-landing-error-cause">{error}</p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn primary" onClick={() => void load()}>
              Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  const textChannels = channels.filter((channel) => channel.kind !== "voice");
  const staffRoleMissing =
    draft.staffRoleId && !roles.some((role) => role.id === draft.staffRoleId);
  const modlogMissing =
    draft.modlogChannelId && !textChannels.some((channel) => channel.id === draft.modlogChannelId);

  return (
    <section className="ds-card" aria-label="Server basics" style={{ marginBottom: 16 }}>
      <div className="ds-card-head">
        <div>
          <h3 className="ds-card-title">Server</h3>
          <div className="ds-card-sub">The basics, in one place — the same values the bot&apos;s own setup writes</div>
        </div>
        <span className="ds-tag">Live</span>
      </div>
      <div className="ds-prot-fields">
        <label className="ds-field">
          Staff role
          <select
            value={draft.staffRoleId}
            disabled={!canManage}
            onChange={(event) => setDraft((prev) => ({ ...prev, staffRoleId: event.target.value }))}
          >
            <option value="">No staff role set</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
            {staffRoleMissing ? (
              <option value={draft.staffRoleId}>
                {snapshot.names.staffRole || `role ${draft.staffRoleId}`} (not in list)
              </option>
            ) : null}
          </select>
          <span className="ds-lvl-hint">
            The role the bot treats as staff — dashboards, panels, and staff-only commands key off it.
          </span>
        </label>
        <label className="ds-field">
          Log channel
          <select
            value={draft.modlogChannelId}
            disabled={!canManage}
            onChange={(event) => setDraft((prev) => ({ ...prev, modlogChannelId: event.target.value }))}
          >
            <option value="">No log channel set</option>
            {textChannels.map((channel) => (
              <option key={channel.id} value={channel.id}>
                #{channel.name}
              </option>
            ))}
            {modlogMissing ? (
              <option value={draft.modlogChannelId}>
                #{snapshot.names.modlogChannel || `channel ${draft.modlogChannelId}`} (not in list)
              </option>
            ) : null}
          </select>
          <span className="ds-lvl-hint">Where moderation actions and staff events are logged.</span>
        </label>
      </div>
      <div className="ds-lvl-foot">
        <button
          type="button"
          className="ds-btn primary"
          onClick={() => void save()}
          disabled={saving || !canManage}
        >
          {saving ? "Saving…" : "Save settings"}
        </button>
        {!canManage ? (
          <span className="ds-hint">Manager only — changing the staff role changes who counts as staff.</span>
        ) : null}
        {status ? (
          <span className={`ds-lvl-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
            {status.text}
          </span>
        ) : null}
      </div>
      <p className="ds-lvl-note">
        Two fields from the approved design aren&apos;t here yet, on purpose: there&apos;s no server-wide
        timezone in the bot to bind a timezone picker to (each feature keeps its own), and the
        design&apos;s “Reset bot settings” wipe is a destructive operation that gets its own careful
        build rather than a rushed button. Nothing on this page pretends otherwise.
      </p>
    </section>
  );
}
