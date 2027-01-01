"use client";

import { useCallback, useEffect, useState } from "react";
import type { GuildChannelOption, GuildRoleOption } from "@/lib/levelingLive";
import type {
  VerificationConfig,
  VerificationQueueItem,
  VerificationSnapshot,
} from "@/lib/verificationLive";

// Verification (revamp Slice 6) — the audit's clearest "looks like
// settings, isn't" page, rebuilt. The counts / ID results / staff
// decisions below the fold are the page's long-standing server reads
// (passed in as props, unchanged). Everything new — the actual
// configuration and the pending staff-review queue — goes through
// the bot (verification_snapshot / verification_update_settings /
// verification_decide): the bot derives config through its own
// policy modules, verifies every save by read-back before this page
// says "Saved", and runs decisions through the same service
// functions the Discord staff panel calls.
//
// Locked facts shown as information, never as fake editors: the age
// gate is the provider flow's fixed over-21 rule, provider routing
// is picked on the verify site, and what gets stored is pass/fail +
// provider + date only.

export type VerificationPageData = {
  members: { tracked: number | null; verified: number | null; unverified: number | null };
  idResults: {
    userId: string;
    result: string;
    passed: boolean | null;
    provider: string;
    decidedAt: string | null;
  }[];
  recentDecisions: { userId: string; eventType: string; title: string; createdAt: string | null }[];
};

type LoadState = "loading" | "ready" | "unavailable";
type SaveStatus = { kind: "saved" | "error"; text: string } | null;

const MODE_LABELS: Record<string, string> = {
  basic_button: "Simple Verify — one button",
  voice_verify: "Voice Verify",
  id_verify: "ID Verify",
  disabled: "Off — no access verification",
};

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function Toggle({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="ds-toggle-row">
      <span className="ds-toggle-copy">
        <span className="ds-toggle-label">{label}</span>
        {hint ? <span className="ds-toggle-hint">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        className={`ds-switch ${value ? "on" : ""}`}
        disabled={disabled}
        onClick={() => onChange(!value)}
      >
        <span className="ds-switch-knob" />
      </button>
    </div>
  );
}

type Draft = {
  simpleVerify: boolean;
  voiceVerify: boolean;
  idVerify: boolean;
  verifiedRoleId: string;
  unverifiedRoleId: string;
  residentRoleId: string;
  verifyChannelId: string;
  vcVerifyChannelId: string;
  vcQueueChannelId: string;
  waitTimerEnabled: boolean;
  kickHours: string;
  joinGateMode: string;
  joinGateThreshold: string;
};

function draftFromConfig(config: VerificationConfig): Draft {
  return {
    simpleVerify: config.modes.simpleVerify,
    voiceVerify: config.modes.voiceVerify,
    idVerify: config.modes.idVerify,
    verifiedRoleId: config.roles.verified.id || "",
    unverifiedRoleId: config.roles.unverified.id || "",
    residentRoleId: config.roles.resident.id || "",
    verifyChannelId: config.channels.verify.id || "",
    vcVerifyChannelId: config.channels.vcVerify.id || "",
    vcQueueChannelId: config.channels.vcQueue.id || "",
    waitTimerEnabled: config.unverifiedHandling.waitTimerEnabled,
    kickHours: String(config.unverifiedHandling.kickHours),
    joinGateMode: config.joinGate.mode,
    joinGateThreshold: String(config.joinGate.threshold),
  };
}

export default function VerificationClient({
  guildId,
  data,
}: {
  guildId: string;
  data: VerificationPageData;
}) {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<VerificationSnapshot | null>(null);
  const [channels, setChannels] = useState<GuildChannelOption[]>([]);
  const [roles, setRoles] = useState<GuildRoleOption[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(null);
  const [deciding, setDeciding] = useState<string>("");
  const [decideNote, setDecideNote] = useState<SaveStatus>(null);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/verification", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: VerificationSnapshot;
        channels?: GuildChannelOption[];
        roles?: GuildRoleOption[];
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The verification snapshot could not be loaded.");
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setChannels(json.channels || []);
      setRoles(json.roles || []);
      setDraft(draftFromConfig(json.snapshot.config));
      setState("ready");
    } catch {
      setError("The verification snapshot could not be loaded.");
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async () => {
    if (!draft) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/dashboard/verification", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          patch: {
            simple_verify: draft.simpleVerify,
            voice_verify: draft.voiceVerify,
            id_verify: draft.idVerify,
            verified_role_id: draft.verifiedRoleId || null,
            unverified_role_id: draft.unverifiedRoleId || null,
            resident_role_id: draft.residentRoleId || null,
            verify_channel_id: draft.verifyChannelId || null,
            vc_verify_channel_id: draft.vcVerifyChannelId || null,
            vc_verify_queue_channel_id: draft.vcQueueChannelId || null,
            verify_kick_hours: Number(draft.kickHours),
            verification_wait_timer_enabled: draft.waitTimerEnabled,
            join_gate_mode: draft.joinGateMode,
            join_gate_threshold: Number(draft.joinGateThreshold),
          },
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        config?: VerificationConfig;
      } | null;
      if (json?.config) {
        const next = json.config;
        setSnapshot((prev) => (prev ? { ...prev, config: next } : prev));
        setDraft(draftFromConfig(next));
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
  }, [draft]);

  const decide = useCallback(
    async (item: VerificationQueueItem, decision: "approve" | "deny") => {
      setDeciding(`${item.userId}:${decision}`);
      setDecideNote(null);
      try {
        const res = await fetch("/api/dashboard/verification", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "decide", user_id: item.userId, decision }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (res.ok && json?.ok) {
          setDecideNote({
            kind: "saved",
            text: `${item.name || `Member ${item.userId}`} ${decision === "approve" ? "approved" : "denied"} — recorded by the bot.`,
          });
        } else {
          setDecideNote({ kind: "error", text: json?.error || "The decision could not be completed." });
        }
      } catch {
        setDecideNote({ kind: "error", text: "The decision could not reach the server. Try again." });
      } finally {
        setDeciding("");
        // Read the queue back from the bot either way — what the
        // page shows next is the bot's actual pending list.
        void load();
      }
    },
    [load]
  );

  const roleOptions = (current: string) => (
    <>
      <option value="">No role picked</option>
      {roles.map((role) => (
        <option key={role.id} value={role.id}>
          {role.name}
        </option>
      ))}
      {current && !roles.some((role) => role.id === current) ? (
        <option value={current}>role {current} (not in list)</option>
      ) : null}
    </>
  );

  const channelOptions = (current: string, kind: "text" | "voice") => {
    const list = channels.filter((channel) => channel.kind === kind || (kind === "text" && channel.kind === "announcement"));
    return (
      <>
        <option value="">No channel picked</option>
        {list.map((channel) => (
          <option key={channel.id} value={channel.id}>
            #{channel.name}
          </option>
        ))}
        {current && !list.some((channel) => channel.id === current) ? (
          <option value={current}>channel {current} (not in list)</option>
        ) : null}
      </>
    );
  };

  const config = snapshot?.config;
  const providerMonth = snapshot?.counts.providerThisMonth;

  return (
    <>
      <div className="ds-page-head">
        <p className="ds-crumb">Moderation</p>
        <h1>Verification</h1>
        <p>
          The 21+ gate, finally editable here — the old page could only look at it. Didit runs first, Shufti
          catches the overflow.
        </p>
      </div>

      <div className="ds-stats ds-ver-stats">
        <div className="ds-stat">
          <span className="ds-stat-value">{data.members.tracked ?? "—"}</span>
          <span>Members tracked</span>
        </div>
        <div className="ds-stat">
          <span className="ds-stat-value">{data.members.verified ?? "—"}</span>
          <span>Verified members</span>
        </div>
        <div className="ds-stat">
          <span className="ds-stat-value">{data.members.unverified ?? "—"}</span>
          <span>Unverified members</span>
        </div>
      </div>

      {state === "loading" ? (
        <p className="ds-landing-note" role="status">
          <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s verification setup…
        </p>
      ) : state === "unavailable" || !snapshot || !config || !draft ? (
        <div className="ds-landing-error" role="alert">
          <p className="ds-landing-error-title">Verification couldn&apos;t load</p>
          <p className="ds-landing-error-cause">{error}</p>
          <p className="ds-landing-error-cause">
            Nothing here is guessed — when the bot answers, this page shows its real settings and review queue.
          </p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn primary" onClick={() => void load()}>
              Retry
            </button>
          </div>
        </div>
      ) : (
        <div className="ds-ver-grid">
          <section className="ds-card" aria-label="How verification works">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">How verification works</h3>
                <div className="ds-card-sub">
                  Right now: {MODE_LABELS[config.modes.effectiveMode] || config.modes.effectiveMode}
                </div>
              </div>
              <span className={`ds-tag ${config.modes.effectiveMode !== "disabled" ? "on" : ""}`}>
                {config.modes.effectiveMode === "disabled" ? "Off" : "On"}
              </span>
            </div>

            <Toggle
              label="Simple Verify"
              hint="Members press a button in the verify channel and get the verified role."
              value={draft.simpleVerify}
              onChange={(next) => setDraft((prev) => (prev ? { ...prev, simpleVerify: next } : prev))}
            />
            <Toggle
              label="Voice Verify"
              hint="Members join the voice verify channel and staff check them live."
              value={draft.voiceVerify}
              onChange={(next) => setDraft((prev) => (prev ? { ...prev, voiceVerify: next } : prev))}
            />
            <Toggle
              label="ID Verify (21+)"
              hint={
                config.modes.idAllowed
                  ? "Members prove they're over 21 with Didit / Shufti in a private ticket."
                  : "This server isn't on the bot's ID-verify allowlist, so ID checks can't be switched on here."
              }
              value={draft.idVerify}
              disabled={!config.modes.idAllowed && !draft.idVerify}
              onChange={(next) => setDraft((prev) => (prev ? { ...prev, idVerify: next } : prev))}
            />

            <div className="ds-prot-fields">
              <label className="ds-field">
                Role on pass
                <select
                  value={draft.verifiedRoleId}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, verifiedRoleId: event.target.value } : prev))}
                >
                  {roleOptions(draft.verifiedRoleId)}
                </select>
              </label>
              <label className="ds-field">
                Unverified role
                <select
                  value={draft.unverifiedRoleId}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, unverifiedRoleId: event.target.value } : prev))}
                >
                  {roleOptions(draft.unverifiedRoleId)}
                </select>
              </label>
              <label className="ds-field ds-only-desktop">
                Resident role (also granted on pass)
                <select
                  value={draft.residentRoleId}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, residentRoleId: event.target.value } : prev))}
                >
                  {roleOptions(draft.residentRoleId)}
                </select>
              </label>
              <label className="ds-field">
                Verify channel
                <select
                  value={draft.verifyChannelId}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, verifyChannelId: event.target.value } : prev))}
                >
                  {channelOptions(draft.verifyChannelId, "text")}
                </select>
              </label>
              <label className="ds-field">
                Voice verify channel
                <select
                  value={draft.vcVerifyChannelId}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, vcVerifyChannelId: event.target.value } : prev))}
                >
                  {channelOptions(draft.vcVerifyChannelId, "voice")}
                </select>
              </label>
              <label className="ds-field ds-only-desktop">
                Voice queue channel
                <select
                  value={draft.vcQueueChannelId}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, vcQueueChannelId: event.target.value } : prev))}
                >
                  {channelOptions(draft.vcQueueChannelId, "text")}
                </select>
              </label>
            </div>

            <div className="ds-ver-locked">
              <div className="ds-ver-locked-row">
                <span className="ds-toggle-copy">
                  <span className="ds-toggle-label">Minimum age</span>
                  <span className="ds-toggle-hint">
                    Set by the provider check — a pass requires an over-21 result. It isn&apos;t a per-server
                    setting, so it isn&apos;t editable.
                  </span>
                </span>
                <span className="ds-tag">{config.ageGate.minimumAge}+</span>
              </div>
              <div className="ds-ver-locked-row">
                <span className="ds-toggle-copy">
                  <span className="ds-toggle-label">ID providers</span>
                  <span className="ds-toggle-hint">
                    Didit runs first, Shufti Pro catches the overflow. Routing is picked on the verify site,
                    not in the bot — shown here so the page tells the whole truth.
                  </span>
                </span>
                <span className="ds-tag">Didit → Shufti</span>
              </div>
              <div className="ds-ver-locked-row">
                <span className="ds-toggle-copy">
                  <span className="ds-toggle-label">What gets stored</span>
                  <span className="ds-toggle-hint">Locked by design — result only, never documents.</span>
                </span>
                <span className="ds-tag">Pass / fail + provider + date</span>
              </div>
            </div>

            <Toggle
              label="Unverified wait timer"
              hint="Kick members who never finish verifying after the wait below."
              value={draft.waitTimerEnabled}
              onChange={(next) => setDraft((prev) => (prev ? { ...prev, waitTimerEnabled: next } : prev))}
            />
            <div className="ds-prot-fields">
              <label className="ds-field">
                Kick unverified after (hours)
                <input
                  type="number"
                  min={1}
                  max={720}
                  step={1}
                  value={draft.kickHours}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, kickHours: event.target.value } : prev))}
                />
                <span className="ds-lvl-hint">1–720 hours, counted from when the member joined.</span>
              </label>
              <label className="ds-field">
                Join gate — risky new accounts
                <select
                  value={draft.joinGateMode}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, joinGateMode: event.target.value } : prev))}
                >
                  <option value="off">Off — score and alert only</option>
                  <option value="flag">Flag in the mod log</option>
                  <option value="kick">Kick at the threshold</option>
                  <option value="ban">Ban at the threshold</option>
                </select>
              </label>
              <label className="ds-field ds-only-desktop">
                Join-gate risk threshold
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={draft.joinGateThreshold}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, joinGateThreshold: event.target.value } : prev))}
                />
                <span className="ds-lvl-hint">Join risk score (1–100) at or above which the gate acts.</span>
              </label>
            </div>

            <div className="ds-lvl-foot">
              <button type="button" className="ds-btn primary" onClick={() => void save()} disabled={saving}>
                {saving ? "Saving…" : "Save verification settings"}
              </button>
              {status ? (
                <span className={`ds-lvl-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
                  {status.text}
                </span>
              ) : null}
            </div>
          </section>

          <div className="ds-ver-side">
            <section className="ds-card" aria-label="Waiting for staff review">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Waiting for staff review</h3>
                  <div className="ds-card-sub">Submitted checks nobody has decided yet</div>
                </div>
                {snapshot.pendingCount !== null ? (
                  <span className={`ds-tag ${snapshot.pendingCount > 0 ? "on" : ""}`}>{snapshot.pendingCount}</span>
                ) : null}
              </div>
              {!snapshot.queueAvailable ? (
                <>
                  <p className="ds-empty-note">
                    <strong>The review queue isn&apos;t reachable right now.</strong> The bot couldn&apos;t read
                    its verification queue this time — settings above are unaffected.
                  </p>
                  <div className="ds-lvl-foot">
                    <button type="button" className="ds-btn" onClick={() => void load()}>
                      Retry
                    </button>
                  </div>
                </>
              ) : snapshot.queue.length === 0 ? (
                <p className="ds-empty-note">
                  <strong>Nobody is waiting.</strong> When a member submits a check and it needs a person, it
                  lands here for an approve / deny.
                </p>
              ) : (
                <div>
                  {snapshot.queue.map((item) => (
                    <div key={item.userId} className="ds-ver-queue-row">
                      <span className="ds-lvl-leader-main">
                        <span className="ds-lvl-leader-name">{item.name || `member ${item.userId}`}</span>
                        <span className="ds-lvl-leader-sub">
                          {item.channelName ? `#${item.channelName} · ` : ""}submitted {fmtDate(item.submittedAt)}
                          {item.expiresAt ? ` · expires ${fmtDate(item.expiresAt)}` : ""}
                        </span>
                      </span>
                      <span className="ds-ver-queue-actions">
                        <button
                          type="button"
                          className="ds-btn primary small"
                          disabled={Boolean(deciding)}
                          onClick={() => void decide(item, "approve")}
                        >
                          {deciding === `${item.userId}:approve` ? "Approving…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          className="ds-btn danger small"
                          disabled={Boolean(deciding)}
                          onClick={() => void decide(item, "deny")}
                        >
                          {deciding === `${item.userId}:deny` ? "Denying…" : "Deny"}
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {decideNote ? (
                <p className={`ds-lvl-status ${decideNote.kind}`} role={decideNote.kind === "error" ? "alert" : "status"}>
                  {decideNote.text}
                </p>
              ) : null}
            </section>

            <section className="ds-card" aria-label="Recent ID checks">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Recent checks</h3>
                  <div className="ds-card-sub">Newest first — result, provider, and date only</div>
                </div>
              </div>
              {data.idResults.length === 0 ? (
                <p className="ds-empty-note">
                  <strong>No ID checks recorded yet.</strong> When a member finishes a Didit or Shufti check,
                  the result lands here.
                </p>
              ) : (
                <div>
                  {data.idResults.slice(0, 8).map((row, index) => (
                    <div key={`${row.userId}-${index}`} className={`ds-ver-check-row ${index >= 3 ? "ds-ver-check-extra" : ""}`}>
                      <span className="ds-lvl-leader-main">
                        <span className="ds-lvl-leader-name">member {row.userId || "unknown"}</span>
                        <span className="ds-lvl-leader-sub">
                          {row.provider} · {fmtDate(row.decidedAt)}
                        </span>
                      </span>
                      <span className={`ds-tag ${row.passed === true ? "on" : row.passed === false ? "danger" : ""}`}>
                        {row.passed === true ? "Passed" : row.passed === false ? "Failed" : row.result}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {providerMonth ? (
                <p className="ds-lvl-note">
                  This month: {providerMonth.passed} passed · {providerMonth.failed} failed — Didit{" "}
                  {providerMonth.byProvider.didit} · Shufti {providerMonth.byProvider.shufti}.
                </p>
              ) : null}
              {snapshot.counts.decidedThisMonth ? (
                <p className="ds-lvl-note">
                  Staff decided {snapshot.counts.decidedThisMonth.approved + snapshot.counts.decidedThisMonth.denied}{" "}
                  this month ({snapshot.counts.decidedThisMonth.approved} approved ·{" "}
                  {snapshot.counts.decidedThisMonth.denied} denied).
                </p>
              ) : null}
            </section>

            <section className="ds-card" aria-label="Recent staff decisions">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Recent staff decisions</h3>
                  <div className="ds-card-sub">Approvals, denials, and resubmits across every path</div>
                </div>
              </div>
              {data.recentDecisions.length === 0 ? (
                <p className="ds-empty-note">
                  <strong>No decisions recorded yet.</strong> Staff approvals and denials will show up here.
                </p>
              ) : (
                <div>
                  {data.recentDecisions.map((row, index) => (
                    <div key={`${row.userId}-${index}`} className="ds-ver-check-row">
                      <span className="ds-lvl-leader-main">
                        <span className="ds-lvl-leader-name">{row.title || row.eventType}</span>
                        <span className="ds-lvl-leader-sub">
                          member {row.userId || "unknown"} · {fmtDate(row.createdAt)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
