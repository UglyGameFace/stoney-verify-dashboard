"use client";

import { useState } from "react";
import type { AntiNukeState } from "@/lib/serverState";
import type { SpamGuardSettings } from "@/lib/spamGuard";

type Props = {
  initialAntiNuke: AntiNukeState;
  initialSpamGuard: SpamGuardSettings;
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  minHeight: 42,
  borderRadius: 12,
  border: "1px solid rgba(255,255,255,0.16)",
  background: "rgba(255,255,255,0.06)",
  color: "inherit",
  padding: "8px 10px",
};

const labelStyle: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13, fontWeight: 700 };
const gridStyle: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" };

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (next: boolean) => void }) {
  return (
    <label style={{ ...labelStyle, gridTemplateColumns: "1fr auto", alignItems: "center" }}>
      <span>{label}</span>
      <input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} style={{ width: 22, height: 22 }} />
    </label>
  );
}

export default function ProtectionSettingsClient({ initialAntiNuke, initialSpamGuard }: Props) {
  const [antiNuke, setAntiNuke] = useState<AntiNukeState>(initialAntiNuke);
  const [spam, setSpam] = useState<SpamGuardSettings>(initialSpamGuard);
  const [antiStatus, setAntiStatus] = useState("");
  const [spamStatus, setSpamStatus] = useState("");
  const [busy, setBusy] = useState<"antinuke" | "spamguard" | null>(null);

  async function save(scope: "antinuke" | "spamguard", patch: Record<string, unknown>) {
    setBusy(scope);
    if (scope === "antinuke") setAntiStatus("Saving…");
    else setSpamStatus("Saving…");
    try {
      const res = await fetch("/api/dashboard/protection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ scope, patch }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Save failed");
      if (scope === "antinuke") {
        setAntiNuke(json.antiNuke as AntiNukeState);
        setAntiStatus("Saved. The bot now runs exactly what is shown here.");
      } else {
        setSpam(json.spamGuard as SpamGuardSettings);
        setSpamStatus("Saved and read back from the bot's settings table.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Save failed";
      if (scope === "antinuke") setAntiStatus(`Not saved: ${message}`);
      else setSpamStatus(`Not saved: ${message}`);
    } finally {
      setBusy(null);
    }
  }

  const num = (value: number, onChange: (next: number) => void) => (
    <input
      type="number"
      style={inputStyle}
      value={Number.isFinite(value) ? value : 0}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  );

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <section className="card">
        <div className="muted" style={{ marginBottom: 6 }}>Protection · Anti-Nuke</div>
        <h2 style={{ marginTop: 0 }}>Anti-Nuke {antiNuke.enabled ? "— On" : "— Off"}</h2>
        <p className="muted" style={{ lineHeight: 1.55, maxWidth: 720 }}>
          Watches for mass deletes, bans, kicks, and webhook creation. Saved through the same settings
          write the bot itself uses, so Discord and this page can never disagree for long.
        </p>
        <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
          <Toggle label="Anti-nuke enabled" value={antiNuke.enabled} onChange={(v) => setAntiNuke({ ...antiNuke, enabled: v })} />
          <div style={gridStyle}>
            <label style={labelStyle}>
              When it trips
              <select style={inputStyle} value={antiNuke.mode} onChange={(e) => setAntiNuke({ ...antiNuke, mode: e.target.value as AntiNukeState["mode"] })}>
                <option value="contain">Contain — stop the damage</option>
                <option value="alert">Alert only — tell staff</option>
              </select>
            </label>
            <label style={labelStyle}>Window (seconds){num(antiNuke.windowSeconds, (v) => setAntiNuke({ ...antiNuke, windowSeconds: v }))}</label>
            <label style={labelStyle}>Channel deletes to trip{num(antiNuke.channelDeleteThreshold, (v) => setAntiNuke({ ...antiNuke, channelDeleteThreshold: v }))}</label>
            <label style={labelStyle}>Role deletes to trip{num(antiNuke.roleDeleteThreshold, (v) => setAntiNuke({ ...antiNuke, roleDeleteThreshold: v }))}</label>
            <label style={labelStyle}>Bans to trip{num(antiNuke.banThreshold, (v) => setAntiNuke({ ...antiNuke, banThreshold: v }))}</label>
            <label style={labelStyle}>Kicks to trip{num(antiNuke.kickThreshold, (v) => setAntiNuke({ ...antiNuke, kickThreshold: v }))}</label>
            <label style={labelStyle}>Webhook creates to trip{num(antiNuke.webhookCreateThreshold, (v) => setAntiNuke({ ...antiNuke, webhookCreateThreshold: v }))}</label>
          </div>
          <Toggle label="Protect against role escalation" value={antiNuke.protectRoleEscalation} onChange={(v) => setAntiNuke({ ...antiNuke, protectRoleEscalation: v })} />
          <p className="muted" style={{ margin: 0 }}>
            Trusted by anti-nuke right now: {antiNuke.trustedUserCount} people · {antiNuke.trustedRoleCount} roles · {antiNuke.trustedBotCount} bots (managed in Discord).
          </p>
          <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="button primary"
              style={{ width: "auto" }}
              disabled={busy === "antinuke"}
              onClick={() =>
                void save("antinuke", {
                  enabled: antiNuke.enabled,
                  mode: antiNuke.mode,
                  windowSeconds: antiNuke.windowSeconds,
                  channelDeleteThreshold: antiNuke.channelDeleteThreshold,
                  roleDeleteThreshold: antiNuke.roleDeleteThreshold,
                  banThreshold: antiNuke.banThreshold,
                  kickThreshold: antiNuke.kickThreshold,
                  webhookCreateThreshold: antiNuke.webhookCreateThreshold,
                  protectRoleEscalation: antiNuke.protectRoleEscalation,
                })
              }
            >
              {busy === "antinuke" ? "Saving…" : "Save anti-nuke"}
            </button>
            {antiStatus ? <span className="muted">{antiStatus}</span> : null}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="muted" style={{ marginBottom: 6 }}>Protection · SpamGuard</div>
        <h2 style={{ marginTop: 0 }}>SpamGuard {spam.enabled ? "— On" : "— Off"}</h2>
        <p className="muted" style={{ lineHeight: 1.55, maxWidth: 720 }}>
          Catches message floods, repeated messages, and invite spam.
          {!spam.hasSavedRow ? " This server has no saved SpamGuard row yet — it is running the built-in defaults shown here. Saving creates its row." : ""}
        </p>
        <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
          <Toggle label="SpamGuard enabled" value={spam.enabled} onChange={(v) => setSpam({ ...spam, enabled: v })} />
          <div style={gridStyle}>
            <label style={labelStyle}>
              Action when spam trips
              <select style={inputStyle} value={spam.mode} onChange={(e) => setSpam({ ...spam, mode: e.target.value as SpamGuardSettings["mode"] })}>
                <option value="log_only">Log only</option>
                <option value="delete_only">Delete the messages</option>
                <option value="timeout">Timeout</option>
                <option value="quarantine">Quarantine</option>
                <option value="kick">Kick</option>
                <option value="ban">Ban</option>
              </select>
            </label>
            <label style={labelStyle}>Window (seconds){num(spam.windowSeconds, (v) => setSpam({ ...spam, windowSeconds: v }))}</label>
            <label style={labelStyle}>Messages in window to trip{num(spam.messageThreshold, (v) => setSpam({ ...spam, messageThreshold: v }))}</label>
            <label style={labelStyle}>Repeated messages to trip{num(spam.duplicateThreshold, (v) => setSpam({ ...spam, duplicateThreshold: v }))}</label>
            <label style={labelStyle}>Invites in window to trip{num(spam.inviteThreshold, (v) => setSpam({ ...spam, inviteThreshold: v }))}</label>
            <label style={labelStyle}>Timeout length (minutes){num(spam.timeoutMinutes, (v) => setSpam({ ...spam, timeoutMinutes: v }))}</label>
            <label style={labelStyle}>Cooldown (seconds){num(spam.cooldownSeconds, (v) => setSpam({ ...spam, cooldownSeconds: v }))}</label>
            <label style={labelStyle}>Extra messages to delete{num(spam.deleteHistory, (v) => setSpam({ ...spam, deleteHistory: v }))}</label>
          </div>
          <div style={gridStyle}>
            <Toggle label="Also apply to verified members" value={spam.applyToVerifiedUsers} onChange={(v) => setSpam({ ...spam, applyToVerifiedUsers: v })} />
            <Toggle label="Only block invites from outside servers" value={spam.blockExternalInvitesOnly} onChange={(v) => setSpam({ ...spam, blockExternalInvitesOnly: v })} />
            <Toggle label="Allow this server's own invites" value={spam.allowServerInvites} onChange={(v) => setSpam({ ...spam, allowServerInvites: v })} />
          </div>
          <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="button primary"
              style={{ width: "auto" }}
              disabled={busy === "spamguard"}
              onClick={() =>
                void save("spamguard", {
                  enabled: spam.enabled,
                  mode: spam.mode,
                  applyToVerifiedUsers: spam.applyToVerifiedUsers,
                  blockExternalInvitesOnly: spam.blockExternalInvitesOnly,
                  allowServerInvites: spam.allowServerInvites,
                  windowSeconds: spam.windowSeconds,
                  messageThreshold: spam.messageThreshold,
                  duplicateThreshold: spam.duplicateThreshold,
                  inviteThreshold: spam.inviteThreshold,
                  multiInviteImmediate: spam.multiInviteImmediate,
                  deleteHistory: spam.deleteHistory,
                  timeoutMinutes: spam.timeoutMinutes,
                  cooldownSeconds: spam.cooldownSeconds,
                })
              }
            >
              {busy === "spamguard" ? "Saving…" : "Save SpamGuard"}
            </button>
            {spamStatus ? <span className="muted">{spamStatus}</span> : null}
          </div>
        </div>
      </section>
    </div>
  );
}
