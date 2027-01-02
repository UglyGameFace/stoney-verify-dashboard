"use client";

import { useCallback, useEffect, useState } from "react";
import type { AntiNukeState } from "@/lib/serverState";
import type { SpamGuardSettings } from "@/lib/spamGuard";
import type { ProtectionLiveState, QuarantineEntry, SecurityDepthSettings } from "@/lib/protectionLive";
import { usePanic } from "@/components/shell/PanicControl";
import { AlertTriangleIcon } from "@/components/shell/icons";

// The revamped Protection page, built to the owner-approved mockup.
// Desktop: panic + raid on top, anti-nuke and SpamGuard & honeypot in
// the middle, the quarantine table full-width at the bottom. Phone:
// emergencies first — one big panic button, raid card, a condensed
// everyday-protection card, quarantine as stacked full-width restores.
// Every control writes the storage the bot itself reads, or queues a
// bot_command the bot executes with its own functions. Nothing here is
// a display-only toggle.

type Props = {
  guildId: string;
  initialAntiNuke: AntiNukeState;
  initialSpamGuard: SpamGuardSettings;
  initialLive: ProtectionLiveState;
  canManage: boolean;
};

type CommandOutcome = { ok: boolean; status: string; result: Record<string, unknown>; error: string };

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function relTime(iso: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

async function queueAndWait(scope: string, patch: Record<string, unknown>): Promise<CommandOutcome> {
  const res = await fetch("/api/dashboard/protection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ scope, patch }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok || !json?.commandId) {
    return { ok: false, status: "failed", result: {}, error: json?.error || "Could not reach the bot." };
  }
  const commandId = String(json.commandId);
  const started = Date.now();
  while (Date.now() - started < 90_000) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      const poll = await fetch(`/api/bot-commands/${encodeURIComponent(commandId)}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const pollJson = await poll.json().catch(() => null);
      const command = pollJson?.command || {};
      if (command.status === "completed") {
        return { ok: true, status: "completed", result: (command.result || {}) as Record<string, unknown>, error: "" };
      }
      if (command.status === "failed") {
        return { ok: false, status: "failed", result: {}, error: clean(command.error) || "The bot could not complete that." };
      }
    } catch {
      /* keep polling */
    }
  }
  return { ok: false, status: "failed", result: {}, error: "The bot did not answer in time. Check the server in Discord, then try again." };
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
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
        onClick={() => onChange(!value)}
      >
        <span className="ds-switch-knob" />
      </button>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  return (
    <label className="ds-slider-row">
      <span className="ds-slider-head">
        <span>{label}</span>
        <span className="ds-mono ds-slider-value">{value}</span>
      </span>
      <input type="range" min={min} max={max} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

export default function ProtectionClient({ initialAntiNuke, initialSpamGuard, initialLive, canManage }: Props) {
  const panicControl = usePanic();
  const [antiNuke, setAntiNuke] = useState<AntiNukeState>(initialAntiNuke);
  const [spam, setSpam] = useState<SpamGuardSettings>(initialSpamGuard);
  const [settings, setSettings] = useState<SecurityDepthSettings>(initialLive.settings);
  const [raid, setRaid] = useState(initialLive.raid);
  const [quarantine, setQuarantine] = useState(initialLive.quarantine);
  const [quarantineState, setQuarantineState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [channels] = useState(initialLive.channels);
  const [restoredIds, setRestoredIds] = useState<Record<string, boolean>>({});
  const [rowNotes, setRowNotes] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>("");

  const panicActive = panicControl.panic ? panicControl.panic.active : initialLive.panic.active;

  const refetch = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/protection", { cache: "no-store", credentials: "same-origin" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) return;
      if (json.antiNuke) setAntiNuke(json.antiNuke as AntiNukeState);
      if (json.spamGuard) setSpam(json.spamGuard as SpamGuardSettings);
      if (json.live) {
        const live = json.live as ProtectionLiveState;
        setSettings(live.settings);
        setRaid(live.raid);
      }
    } catch {
      /* keep the last known state */
    }
  }, []);

  // The quarantine table lives in the bot's own Postgres, which this
  // dashboard cannot read directly — the list comes from the bot
  // itself, as a quarantine_list command result.
  const loadQuarantine = useCallback(async () => {
    setQuarantineState("loading");
    const outcome = await queueAndWait("quarantine_list", {});
    if (!outcome.ok || clean(outcome.result.status) !== "ok") {
      setQuarantineState("unavailable");
      return;
    }
    const rawEntries = Array.isArray(outcome.result.entries) ? outcome.result.entries : [];
    const entries: QuarantineEntry[] = rawEntries.map((raw) => {
      const row = (raw || {}) as Record<string, unknown>;
      return {
        userId: clean(row.user_id),
        username: clean(row.username) || null,
        roleCount: Number(row.role_count) || 0,
        reason: clean(row.reason),
        heldAt: clean(row.held_at) || null,
      };
    }).filter((entry) => entry.userId);
    setQuarantine({ available: true, entries });
    setQuarantineState("ready");
  }, []);

  useEffect(() => {
    void loadQuarantine();
  }, [loadQuarantine]);

  // Panic flips (from this page, Home, or the shell button) re-read the
  // whole page state so raid/quarantine/settings stay truthful too.
  useEffect(() => {
    if (panicControl.changeNonce > 0) void refetch();
  }, [panicControl.changeNonce, refetch]);

  async function save(scope: "antinuke" | "spamguard" | "security", patch: Record<string, unknown>, key: string) {
    setBusy(key);
    setStatus((prev) => ({ ...prev, [key]: "Saving…" }));
    try {
      const res = await fetch("/api/dashboard/protection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ scope, patch }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Save failed");
      if (json.antiNuke) setAntiNuke(json.antiNuke as AntiNukeState);
      if (json.spamGuard) setSpam(json.spamGuard as SpamGuardSettings);
      if (json.live) {
        const live = json.live as ProtectionLiveState;
        setSettings(live.settings);
        setRaid(live.raid);
      }
      setStatus((prev) => ({ ...prev, [key]: "Saved — this is what the bot is running now." }));
    } catch (err) {
      setStatus((prev) => ({ ...prev, [key]: `Not saved: ${err instanceof Error ? err.message : "Save failed"}` }));
    } finally {
      setBusy("");
    }
  }

  async function runCommand(scope: "raid_engage" | "raid_lift", key: string) {
    setBusy(key);
    setStatus((prev) => ({ ...prev, [key]: "Sending to the bot…" }));
    const outcome = await queueAndWait(scope, {});
    setBusy("");
    if (!outcome.ok) {
      setStatus((prev) => ({ ...prev, [key]: `Not done: ${outcome.error}` }));
      return;
    }
    setStatus((prev) => ({ ...prev, [key]: scope === "raid_engage" ? "Raid mode is on." : "Raid mode is off." }));
    await refetch();
  }

  async function restore(entry: QuarantineEntry) {
    const key = `restore-${entry.userId}`;
    setBusy(key);
    setRowNotes((prev) => ({ ...prev, [entry.userId]: "Sending to the bot…" }));
    const outcome = await queueAndWait("quarantine_restore", { userId: entry.userId });
    setBusy("");
    if (!outcome.ok) {
      setRowNotes((prev) => ({ ...prev, [entry.userId]: `Not restored: ${outcome.error}` }));
      return;
    }
    const resultStatus = clean(outcome.result.status);
    if (resultStatus === "restored") {
      setRestoredIds((prev) => ({ ...prev, [entry.userId]: true }));
      setRowNotes((prev) => ({ ...prev, [entry.userId]: "" }));
    } else if (resultStatus === "member_absent") {
      setRowNotes((prev) => ({
        ...prev,
        [entry.userId]: "That member isn't in the server right now — the saved roles stay on record until they rejoin.",
      }));
    } else if (resultStatus === "already_closed") {
      setRestoredIds((prev) => ({ ...prev, [entry.userId]: true }));
      setRowNotes((prev) => ({ ...prev, [entry.userId]: "" }));
    } else if (resultStatus === "storage_unavailable") {
      setRowNotes((prev) => ({
        ...prev,
        [entry.userId]: "Quarantine storage didn't answer the bot. The Restore Roles button on the incident post in Discord runs the same restore.",
      }));
    } else {
      setRowNotes((prev) => ({ ...prev, [entry.userId]: "The bot answered without a restore result — check the member's roles in Discord." }));
    }
    await loadQuarantine();
  }

  const honeypotOn = Boolean(settings.honeypotChannelId);
  const heldCount = quarantine.entries.filter((entry) => !restoredIds[entry.userId]).length;

  return (
    <div className="ds-prot-page">
      <div className="ds-page-head">
        <h1>Protection</h1>
        <p>Panic and raid controls sit at the top where a bad night needs them — not buried in a settings scroll.</p>
      </div>

      {/* phone-only emergency button (mockup: emergencies first) */}
      <button
        type="button"
        className="ds-panic-big ds-only-mobile"
        disabled={!panicActive && !canManage}
        title={!panicActive && !canManage ? "Manager only" : undefined}
        onClick={panicControl.openDialog}
      >
        <AlertTriangleIcon size={20} />
        {panicActive ? "Panic mode is on — manage it" : "Start panic mode"}
      </button>

      <div className="ds-prot-grid">
        {/* ------------------------------------------------ panic (desktop card) */}
        <section className="ds-card ds-prot-panic ds-prot-area-panic" aria-label="Panic mode">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">Panic mode</h3>
              <div className="ds-card-sub">Locks every channel, pauses new joins, and pings all staff. For raids and nukes in progress.</div>
            </div>
            <span className="ds-tag bad">Emergency</span>
          </div>
          {panicActive ? (
            <>
              <p className="ds-prot-state-line">
                <strong>Panic mode is on.</strong>{" "}
                {initialLive.panic.engagedAt ? `Engaged ${relTime(initialLive.panic.engagedAt)}.` : ""} Ending it restores every
                channel permission exactly as it was.
              </p>
              <button type="button" className="ds-btn danger block" onClick={panicControl.openDialog}>
                End panic mode
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="ds-btn danger block"
                disabled={!canManage}
                title={canManage ? undefined : "Manager only"}
                onClick={panicControl.openDialog}
              >
                Start panic mode
              </button>
              {!canManage ? <p className="ds-prot-status">Starting panic mode is manager-only.</p> : null}
            </>
          )}
          <div className="ds-prot-divider" />
          <Toggle
            label="Auto-start on anti-nuke containment"
            hint="When anti-nuke stops an attack, panic mode engages by itself"
            value={settings.panicAutoTrigger}
            onChange={(v) => setSettings({ ...settings, panicAutoTrigger: v })}
          />
          <label className="ds-field">
            <span>Auto-lift after (minutes, 0 = never)</span>
            <input
              type="number"
              min={0}
              max={240}
              value={settings.panicAutoLiftMinutes}
              onChange={(event) => setSettings({ ...settings, panicAutoLiftMinutes: Number(event.target.value) })}
            />
          </label>
          <div className="ds-prot-actions">
            <button
              type="button"
              className="ds-btn primary"
              disabled={busy === "security-panic"}
              onClick={() =>
                void save(
                  "security",
                  { panicAutoTrigger: settings.panicAutoTrigger, panicAutoLiftMinutes: settings.panicAutoLiftMinutes },
                  "security-panic"
                )
              }
            >
              {busy === "security-panic" ? "Saving…" : "Save panic settings"}
            </button>
            {status["security-panic"] ? <span className="ds-prot-status">{status["security-panic"]}</span> : null}
          </div>
        </section>

        {/* ------------------------------------------------ raid */}
        <section className="ds-card ds-prot-area-raid" aria-label="Raid mode">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">Raid mode</h3>
              <div className="ds-card-sub">Invites pause, and joining accounts younger than the minimum age are kicked on sight.</div>
            </div>
            <span className="ds-tag warn">Heightened</span>
          </div>
          <p className="ds-prot-state-line">
            {raid.active ? (
              <>
                <strong>Raid mode is ON</strong> until {raid.until ? new Date(raid.until).toLocaleString() : "it is ended"}.
              </>
            ) : (
              "Raid mode is off."
            )}
          </p>
          {raid.active ? (
            <button type="button" className="ds-btn block" disabled={busy === "raid"} onClick={() => void runCommand("raid_lift", "raid")}>
              {busy === "raid" ? "Working…" : "End raid mode"}
            </button>
          ) : (
            <button
              type="button"
              className="ds-btn block"
              disabled={busy === "raid" || !canManage}
              title={canManage ? undefined : "Manager only"}
              onClick={() => void runCommand("raid_engage", "raid")}
            >
              {busy === "raid" ? "Working…" : "Start raid mode"}
            </button>
          )}
          {!canManage && !raid.active ? <p className="ds-prot-status">Starting raid mode is manager-only.</p> : null}
          {status.raid ? <p className="ds-prot-status">{status.raid}</p> : null}
          <div className="ds-prot-divider" />
          <Toggle
            label="Auto-start on a RaidGuard alert"
            hint="RaidGuard watches join bursts; with this on, an alert starts raid mode by itself"
            value={settings.raidModeEnabled}
            onChange={(v) => setSettings({ ...settings, raidModeEnabled: v })}
          />
          <div className="ds-prot-fields">
            <label className="ds-field">
              <span>Duration (minutes)</span>
              <input
                type="number"
                min={5}
                max={240}
                value={settings.raidDurationMinutes}
                onChange={(event) => setSettings({ ...settings, raidDurationMinutes: Number(event.target.value) })}
              />
            </label>
            <label className="ds-field">
              <span>Minimum account age (days)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={settings.raidMinAccountAgeDays}
                onChange={(event) => setSettings({ ...settings, raidMinAccountAgeDays: Number(event.target.value) })}
              />
            </label>
          </div>
          <div className="ds-prot-actions">
            <button
              type="button"
              className="ds-btn primary"
              disabled={busy === "security-raid"}
              onClick={() =>
                void save(
                  "security",
                  {
                    raidModeEnabled: settings.raidModeEnabled,
                    raidDurationMinutes: settings.raidDurationMinutes,
                    raidMinAccountAgeDays: settings.raidMinAccountAgeDays,
                  },
                  "security-raid"
                )
              }
            >
              {busy === "security-raid" ? "Saving…" : "Save raid settings"}
            </button>
            {status["security-raid"] ? <span className="ds-prot-status">{status["security-raid"]}</span> : null}
          </div>
        </section>

        {/* ------------------------------------------------ anti-nuke */}
        <section className="ds-card ds-prot-area-antinuke" aria-label="Anti-nuke thresholds">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">Anti-nuke thresholds</h3>
              <div className="ds-card-sub">Actions inside {antiNuke.windowSeconds} seconds before Dank Shield steps in</div>
            </div>
            <span className={`ds-tag ${antiNuke.enabled ? "on" : ""}`}>{antiNuke.enabled ? "On" : "Off"}</span>
          </div>
          <div className="ds-only-desktop">
            <Slider label="Channel deletes" value={antiNuke.channelDeleteThreshold} min={2} max={15} onChange={(v) => setAntiNuke({ ...antiNuke, channelDeleteThreshold: v })} />
            <Slider label="Role deletes" value={antiNuke.roleDeleteThreshold} min={2} max={15} onChange={(v) => setAntiNuke({ ...antiNuke, roleDeleteThreshold: v })} />
            <Slider label="Mass bans" value={antiNuke.banThreshold} min={2} max={15} onChange={(v) => setAntiNuke({ ...antiNuke, banThreshold: v })} />
            <Slider label="Mass kicks" value={antiNuke.kickThreshold} min={2} max={15} onChange={(v) => setAntiNuke({ ...antiNuke, kickThreshold: v })} />
            <Slider label="Webhook creates" value={antiNuke.webhookCreateThreshold} min={2} max={15} onChange={(v) => setAntiNuke({ ...antiNuke, webhookCreateThreshold: v })} />
            <div className="ds-prot-fields">
              <label className="ds-field">
                <span>On trigger</span>
                <select value={antiNuke.mode} onChange={(event) => setAntiNuke({ ...antiNuke, mode: event.target.value as AntiNukeState["mode"] })}>
                  <option value="contain">Quarantine + strip roles</option>
                  <option value="alert">Alert staff only</option>
                </select>
              </label>
              <label className="ds-field">
                <span>Window (seconds)</span>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={antiNuke.windowSeconds}
                  onChange={(event) => setAntiNuke({ ...antiNuke, windowSeconds: Number(event.target.value) })}
                />
              </label>
            </div>
          </div>
          <Toggle
            label="Anti-nuke"
            hint={`${antiNuke.channelDeleteThreshold} channel deletes in ${antiNuke.windowSeconds}s trips it`}
            value={antiNuke.enabled}
            onChange={(v) => setAntiNuke({ ...antiNuke, enabled: v })}
          />
          <Toggle
            label="Protect against role escalation"
            hint="Stops a rogue account handing itself stronger roles"
            value={antiNuke.protectRoleEscalation}
            onChange={(v) => setAntiNuke({ ...antiNuke, protectRoleEscalation: v })}
          />
          <p className="ds-prot-note">
            Trusted by anti-nuke right now: {antiNuke.trustedUserCount} people · {antiNuke.trustedRoleCount} roles · {antiNuke.trustedBotCount} bots
            (managed in Discord).
          </p>
          <div className="ds-prot-actions">
            <button
              type="button"
              className="ds-btn primary"
              disabled={busy === "antinuke"}
              onClick={() =>
                void save(
                  "antinuke",
                  {
                    enabled: antiNuke.enabled,
                    mode: antiNuke.mode,
                    windowSeconds: antiNuke.windowSeconds,
                    channelDeleteThreshold: antiNuke.channelDeleteThreshold,
                    roleDeleteThreshold: antiNuke.roleDeleteThreshold,
                    banThreshold: antiNuke.banThreshold,
                    kickThreshold: antiNuke.kickThreshold,
                    webhookCreateThreshold: antiNuke.webhookCreateThreshold,
                    protectRoleEscalation: antiNuke.protectRoleEscalation,
                  },
                  "antinuke"
                )
              }
            >
              {busy === "antinuke" ? "Saving…" : "Save anti-nuke"}
            </button>
            {status.antinuke ? <span className="ds-prot-status">{status.antinuke}</span> : null}
          </div>
        </section>

        {/* ------------------------------------------------ spamguard + honeypot */}
        <section className="ds-card ds-prot-area-spam" aria-label="SpamGuard and honeypot">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">SpamGuard &amp; honeypot</h3>
              <div className="ds-card-sub">Everyday filtering, running quietly</div>
            </div>
            <span className={`ds-tag ${spam.enabled ? "on" : ""}`}>{spam.enabled ? "On" : "Off"}</span>
          </div>
          <Toggle
            label="SpamGuard"
            hint="Link floods, repeat spam, raid phrases"
            value={spam.enabled}
            onChange={(v) => setSpam({ ...spam, enabled: v })}
          />
          <div className="ds-only-desktop">
            <label className="ds-field">
              <span>Action when spam trips</span>
              <select value={spam.mode} onChange={(event) => setSpam({ ...spam, mode: event.target.value as SpamGuardSettings["mode"] })}>
                <option value="log_only">Log only</option>
                <option value="delete_only">Delete the messages</option>
                <option value="timeout">Timeout</option>
                <option value="quarantine">Quarantine</option>
                <option value="kick">Kick</option>
                <option value="ban">Ban</option>
              </select>
            </label>
          </div>
          <div className="ds-prot-actions">
            <button
              type="button"
              className="ds-btn primary"
              disabled={busy === "spamguard"}
              onClick={() =>
                void save(
                  "spamguard",
                  {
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
                  },
                  "spamguard"
                )
              }
            >
              {busy === "spamguard" ? "Saving…" : "Save SpamGuard"}
            </button>
            {status.spamguard ? <span className="ds-prot-status">{status.spamguard}</span> : null}
          </div>
          <div className="ds-prot-divider" />
          <Toggle
            label="Honeypot channel"
            hint={honeypotOn ? "Posting in the trap channel springs it" : "Pick a trap channel below to arm it"}
            value={honeypotOn}
            onChange={(v) => setSettings({ ...settings, honeypotChannelId: v ? settings.honeypotChannelId : "" })}
          />
          <div className="ds-prot-fields">
            <label className="ds-field">
              <span>Trap channel</span>
              <select
                value={settings.honeypotChannelId}
                onChange={(event) => setSettings({ ...settings, honeypotChannelId: event.target.value })}
              >
                <option value="">Not set</option>
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name}
                  </option>
                ))}
                {settings.honeypotChannelId && !channels.some((channel) => channel.id === settings.honeypotChannelId) ? (
                  <option value={settings.honeypotChannelId}>#{settings.honeypotChannelId} (current)</option>
                ) : null}
              </select>
            </label>
            <label className="ds-field">
              <span>When it springs</span>
              <select
                value={settings.honeypotAction}
                onChange={(event) => setSettings({ ...settings, honeypotAction: event.target.value as SecurityDepthSettings["honeypotAction"] })}
              >
                <option value="timeout">Timeout the member</option>
                <option value="kick">Kick the member</option>
              </select>
            </label>
            <label className="ds-field">
              <span>Timeout length (minutes)</span>
              <input
                type="number"
                min={1}
                max={40320}
                value={settings.honeypotTimeoutMinutes}
                onChange={(event) => setSettings({ ...settings, honeypotTimeoutMinutes: Number(event.target.value) })}
              />
            </label>
          </div>
          <div className="ds-prot-actions">
            <button
              type="button"
              className="ds-btn primary"
              disabled={busy === "security-honeypot"}
              onClick={() =>
                void save(
                  "security",
                  {
                    honeypotChannelId: settings.honeypotChannelId,
                    honeypotAction: settings.honeypotAction,
                    honeypotTimeoutMinutes: settings.honeypotTimeoutMinutes,
                  },
                  "security-honeypot"
                )
              }
            >
              {busy === "security-honeypot" ? "Saving…" : "Save honeypot"}
            </button>
            {status["security-honeypot"] ? <span className="ds-prot-status">{status["security-honeypot"]}</span> : null}
          </div>
        </section>

        {/* ------------------------------------------------ quarantine */}
        <section className="ds-card ds-prot-area-quarantine" aria-label="Quarantine — held members">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">Quarantine — held members</h3>
              <div className="ds-card-sub">Restore returns roles exactly as they were when the member was held.</div>
            </div>
            <span className="ds-tag">{heldCount} held</span>
          </div>
          {quarantineState === "loading" ? (
            <p className="ds-prot-note">Asking the bot for the held list…</p>
          ) : quarantineState === "unavailable" || !quarantine.available ? (
            <p className="ds-prot-note">
              The quarantine list isn&apos;t readable from the dashboard right now — the held list lives in the
              bot&apos;s own database and the bot didn&apos;t answer. Nothing is hidden: restores still work from
              the <strong>Restore Roles</strong> button on the incident post in Discord, which runs the same
              restore the dashboard uses.
            </p>
          ) : quarantine.entries.length === 0 ? (
            <p className="ds-prot-note">Nobody is held right now. When anti-nuke containment strips a member&apos;s roles, they land here with their roles saved.</p>
          ) : (
            <>
              <table className="ds-prot-table ds-only-desktop">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Held for</th>
                    <th>Held</th>
                    <th aria-label="Action" />
                  </tr>
                </thead>
                <tbody>
                  {quarantine.entries.map((entry) =>
                    restoredIds[entry.userId] ? (
                      <tr key={entry.userId}>
                        <td colSpan={4} className="ds-prot-restored">
                          {(entry.username || entry.userId)} restored — roles returned exactly as held.
                        </td>
                      </tr>
                    ) : (
                      <tr key={entry.userId}>
                        <td>
                          <div className="ds-prot-member">{entry.username || "Unknown member"}</div>
                          <div className="ds-prot-member-id ds-mono">{entry.userId}</div>
                        </td>
                        <td>{entry.reason || "Roles held by containment"}</td>
                        <td>{relTime(entry.heldAt)}</td>
                        <td className="ds-prot-table-action">
                          <button type="button" className="ds-btn primary small" disabled={busy === `restore-${entry.userId}`} onClick={() => void restore(entry)}>
                            {busy === `restore-${entry.userId}` ? "Working…" : "Restore"}
                          </button>
                          {rowNotes[entry.userId] ? <div className="ds-prot-row-note">{rowNotes[entry.userId]}</div> : null}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
              <div className="ds-only-mobile">
                {quarantine.entries.map((entry) => (
                  <div key={entry.userId} className="ds-prot-held-row">
                    <div className="ds-prot-member">{entry.username || "Unknown member"}</div>
                    <div className="ds-prot-member-meta">
                      {(entry.reason || "Roles held by containment")} · {relTime(entry.heldAt)}
                    </div>
                    {restoredIds[entry.userId] ? (
                      <p className="ds-prot-restored">{(entry.username || entry.userId)} restored ✓</p>
                    ) : (
                      <button
                        type="button"
                        className="ds-btn primary block"
                        disabled={busy === `restore-${entry.userId}`}
                        onClick={() => void restore(entry)}
                      >
                        {busy === `restore-${entry.userId}` ? "Working…" : `Restore ${entry.username || "member"}`}
                      </button>
                    )}
                    {rowNotes[entry.userId] ? <div className="ds-prot-row-note">{rowNotes[entry.userId]}</div> : null}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
