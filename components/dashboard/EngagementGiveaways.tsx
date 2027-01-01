"use client";

import { useCallback, useEffect, useState } from "react";
import type { GuildChannelOption, GuildRoleOption } from "@/lib/levelingLive";
import type { Giveaway, GiveawaysSnapshot } from "@/lib/giveawaysLive";

// Engagement → Giveaways (revamp Slice 5). Giveaways live in the
// bot's Postgres, so reads and actions go through the bot
// (giveaways_snapshot / giveaway_end_early / giveaway_reroll /
// giveaway_create commands). End-early and reroll run the same
// giveaway_runtime functions the Discord panel's buttons run; every
// action comes back with the giveaway re-read by the bot, and this
// page re-reads the whole list after acting — the bot's state is
// the only truth shown here.
//
// There is no guild-level giveaway settings object in the bot —
// every rule (required role, bonus entries, ignored roles, minimum
// level, winner role, winner DM) is set per giveaway at creation,
// which is why the create form carries them.

type LoadState = "loading" | "ready" | "unavailable";
type Notice = { kind: "saved" | "error"; text: string } | null;

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function fmtWhen(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function fmtCountdown(iso: string | null, now: number): string {
  if (!iso) return "";
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return "";
  const diff = target - now;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86_400_000);
  const hours = Math.floor((abs % 86_400_000) / 3_600_000);
  const minutes = Math.floor((abs % 3_600_000) / 60_000);
  const text = days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`;
  return diff >= 0 ? `Ends in ${text}` : `Ended ${text} ago`;
}

function timeProgress(giveaway: Giveaway, now: number): number | null {
  if (!giveaway.createdAt || !giveaway.endsAt) return null;
  const start = new Date(giveaway.createdAt).getTime();
  const end = new Date(giveaway.endsAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  return Math.min(100, Math.max(0, Math.round(((now - start) / (end - start)) * 100)));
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

const DURATION_PRESETS: { label: string; minutes: number }[] = [
  { label: "1 hour", minutes: 60 },
  { label: "24 hours", minutes: 1440 },
  { label: "3 days", minutes: 4320 },
  { label: "1 week", minutes: 10080 },
];

export default function EngagementGiveaways() {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<GiveawaysSnapshot | null>(null);
  const [channels, setChannels] = useState<GuildChannelOption[]>([]);
  const [roles, setRoles] = useState<GuildRoleOption[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [acting, setActing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const [form, setForm] = useState<{
    prize: string;
    channelId: string;
    durationMinutes: string;
    customDuration: string;
    winnerCount: string;
    requirement: "anyone" | "role" | "level";
    requiredRoleId: string;
    minLevel: string;
    startDelayMinutes: string;
    winnerRoleId: string;
    dmWinners: boolean;
    ignoredRoleIds: string[];
    bonusRows: { roleId: string; bonus: string }[];
  }>({
    prize: "",
    channelId: "",
    durationMinutes: "1440",
    customDuration: "",
    winnerCount: "1",
    requirement: "anyone",
    requiredRoleId: "",
    minLevel: "",
    startDelayMinutes: "0",
    winnerRoleId: "",
    dmWinners: true,
    ignoredRoleIds: [],
    bonusRows: [],
  });
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/giveaways", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: GiveawaysSnapshot;
        channels?: GuildChannelOption[];
        roles?: GuildRoleOption[];
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The giveaways snapshot could not be loaded.");
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setChannels(json.channels || []);
      setRoles(json.roles || []);
      setState("ready");
    } catch {
      setError("The giveaways snapshot could not be loaded.");
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const act = useCallback(
    async (action: "end_early" | "reroll", giveaway: Giveaway) => {
      const key = `${action}:${giveaway.giveawayId}`;
      setActing(key);
      setNotice(null);
      try {
        const res = await fetch("/api/dashboard/giveaways", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, giveaway_id: giveaway.giveawayId }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (res.ok && json?.ok) {
          setNotice({
            kind: "saved",
            text:
              action === "end_early"
                ? `“${giveaway.prize}” ended and its winners were drawn and announced.`
                : `“${giveaway.prize}” was rerolled — the new winners are announced in the channel.`,
          });
        } else {
          setNotice({ kind: "error", text: json?.error || "That action did not go through." });
        }
      } catch {
        setNotice({ kind: "error", text: "That action could not reach the server. Try again." });
      } finally {
        setActing(null);
        setConfirming(null);
        await load();
      }
    },
    [load]
  );

  const create = useCallback(async () => {
    setCreating(true);
    setNotice(null);
    try {
      const duration =
        form.durationMinutes === "custom" ? Number(form.customDuration) : Number(form.durationMinutes);
      const bonusEntries: Record<string, number> = {};
      for (const row of form.bonusRows) {
        if (row.roleId && Number(row.bonus) > 0) bonusEntries[row.roleId] = Math.trunc(Number(row.bonus));
      }
      const res = await fetch("/api/dashboard/giveaways", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          params: {
            prize: form.prize,
            channel_id: form.channelId || null,
            duration_minutes: duration,
            start_delay_minutes: Number(form.startDelayMinutes) || 0,
            winner_count: Number(form.winnerCount) || 1,
            required_role_id: form.requirement === "role" ? form.requiredRoleId || null : null,
            min_level: form.requirement === "level" ? Number(form.minLevel) || 0 : 0,
            winner_role_id: form.winnerRoleId || null,
            dm_winners: form.dmWinners,
            ignored_role_ids: form.ignoredRoleIds,
            bonus_entries: bonusEntries,
          },
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        posted?: boolean;
      } | null;
      if (res.ok && json?.ok) {
        setNotice({
          kind: "saved",
          text:
            Number(form.startDelayMinutes) > 0
              ? "Giveaway scheduled — the bot posts it when its start time arrives."
              : "Giveaway created and posted — members can enter now.",
        });
        setForm((prev) => ({ ...prev, prize: "" }));
      } else {
        setNotice({ kind: "error", text: json?.error || "The giveaway could not be created." });
      }
    } catch {
      setNotice({ kind: "error", text: "The create could not reach the server. Try again." });
    } finally {
      setCreating(false);
      await load();
    }
  }, [form, load]);

  if (state === "loading") {
    return (
      <p className="ds-landing-note" role="status">
        <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s giveaways…
      </p>
    );
  }

  if (state === "unavailable" || !snapshot) {
    return (
      <div className="ds-landing-error" role="alert">
        <p className="ds-landing-error-title">Giveaways couldn&apos;t load</p>
        <p className="ds-landing-error-cause">{error}</p>
        <p className="ds-landing-error-cause">
          Nothing here is guessed — when the bot answers, this page shows its real giveaways and entry counts.
        </p>
        <div className="ds-landing-error-actions">
          <button type="button" className="ds-btn primary" onClick={() => void load()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const textChannels = channels.filter((channel) => channel.kind !== "voice");
  const roleName = (id: string | null) => (id ? roles.find((role) => role.id === id)?.name || `role ${id}` : null);

  const requirementLine = (giveaway: Giveaway): string[] => {
    const parts: string[] = [];
    if (giveaway.requiredRoleId) parts.push(`needs the ${roleName(giveaway.requiredRoleId)} role`);
    if (giveaway.minLevel) parts.push(`level ${giveaway.minLevel}+`);
    if (giveaway.ignoredRoleIds.length)
      parts.push(`blocked for ${giveaway.ignoredRoleIds.map((id) => roleName(id)).join(", ")}`);
    if (giveaway.bonusEntries.length)
      parts.push(
        `bonus: ${giveaway.bonusEntries.map((row) => `${roleName(row.roleId)} +${row.bonus}`).join(", ")}`
      );
    if (giveaway.winnerRoleId) parts.push(`winners get the ${roleName(giveaway.winnerRoleId)} role`);
    return parts;
  };

  const actionButtons = (giveaway: Giveaway, action: "end_early" | "reroll", label: string, confirmLabel: string) => {
    const key = `${action}:${giveaway.giveawayId}`;
    if (confirming === key) {
      return (
        <span className="ds-gv-actions">
          <button
            type="button"
            className="ds-btn primary"
            disabled={acting === key}
            onClick={() => void act(action, giveaway)}
          >
            {acting === key ? "Working…" : confirmLabel}
          </button>
          <button type="button" className="ds-btn" onClick={() => setConfirming(null)}>
            Cancel
          </button>
        </span>
      );
    }
    return (
      <button type="button" className="ds-btn" onClick={() => setConfirming(key)}>
        {label}
      </button>
    );
  };

  const giveawayCard = (giveaway: Giveaway) => {
    const progress = giveaway.status === "active" ? timeProgress(giveaway, now) : null;
    return (
      <div key={giveaway.giveawayId} className="ds-gv-item">
        <div className="ds-gv-item-head">
          <span className="ds-gv-prize">{giveaway.prize || "Untitled giveaway"}</span>
          {giveaway.status === "active" ? <span className="ds-tag on">{fmtCountdown(giveaway.endsAt, now)}</span> : null}
          {giveaway.status === "scheduled" ? (
            <span className="ds-tag">Starts {fmtWhen(giveaway.startsAt)}</span>
          ) : null}
          {giveaway.status === "ended" ? <span className="ds-tag">Ended {fmtWhen(giveaway.endedAt)}</span> : null}
        </div>
        <div className="ds-gv-meta">
          {fmt(giveaway.entries)} entr{giveaway.entries === 1 ? "y" : "ies"} · {giveaway.winnerCount} winner
          {giveaway.winnerCount === 1 ? "" : "s"}
          {giveaway.channelName ? ` · posted in #${giveaway.channelName}` : ""}
          {giveaway.hostName ? ` · hosted by ${giveaway.hostName}` : ""}
        </div>
        {requirementLine(giveaway).length ? (
          <div className="ds-gv-meta">{requirementLine(giveaway).join(" · ")}</div>
        ) : null}
        {progress !== null ? (
          <div className="ds-gv-progress" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </div>
        ) : null}
        {giveaway.status === "ended" ? (
          <div className="ds-gv-meta">
            {giveaway.winners.length
              ? `Winner${giveaway.winners.length === 1 ? "" : "s"}: ${giveaway.winners
                  .map((winner) => winner.name || `member ${winner.userId}`)
                  .join(", ")}`
              : "No entries, so no winner was drawn."}
          </div>
        ) : null}
        {giveaway.editHistory.length ? (
          <div className="ds-gv-meta">
            Last edit: {giveaway.editHistory[giveaway.editHistory.length - 1].changes.join("; ")}
          </div>
        ) : null}
        {giveaway.status === "active" ? (
          <div className="ds-gv-actions">{actionButtons(giveaway, "end_early", "End early & draw", "Confirm — end & draw now")}</div>
        ) : null}
        {giveaway.status === "ended" && giveaway.entries > 0 ? (
          <div className="ds-gv-actions">{actionButtons(giveaway, "reroll", "Reroll", "Confirm — draw new winners")}</div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="ds-eng-grid">
      <section className="ds-card" aria-label="Giveaways">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Giveaways</h3>
            <div className="ds-card-sub">Live, scheduled, and recently ended — straight from the bot</div>
          </div>
        </div>
        {notice ? (
          <p className={`ds-lvl-status ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </p>
        ) : null}
        {snapshot.active.length === 0 && snapshot.scheduled.length === 0 && snapshot.ended.length === 0 ? (
          <p className="ds-empty-note">
            <strong>No giveaways yet.</strong> Start one with the form — or from the bot in Discord with{" "}
            <strong>/dank</strong> → Giveaways.
          </p>
        ) : (
          <>
            {snapshot.active.length ? (
              <>
                <div className="ds-lvl-list-head">Live now</div>
                {snapshot.active.map(giveawayCard)}
              </>
            ) : null}
            {snapshot.scheduled.length ? (
              <>
                <div className="ds-lvl-list-head">Scheduled</div>
                {snapshot.scheduled.map(giveawayCard)}
              </>
            ) : null}
            {snapshot.ended.length ? (
              <>
                <div className="ds-lvl-list-head">Recently ended</div>
                {snapshot.ended.map(giveawayCard)}
              </>
            ) : null}
          </>
        )}
      </section>

      <section className="ds-card" aria-label="Start a giveaway">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Start a giveaway</h3>
            <div className="ds-card-sub">Posted by the bot with its Enter button — same as creating one in Discord</div>
          </div>
        </div>
        <div className="ds-prot-fields">
          <label className="ds-field">
            Prize
            <input
              type="text"
              maxLength={200}
              placeholder="What are you giving away?"
              value={form.prize}
              onChange={(event) => setForm((prev) => ({ ...prev, prize: event.target.value }))}
            />
          </label>
          <label className="ds-field">
            Channel
            <select
              value={form.channelId}
              onChange={(event) => setForm((prev) => ({ ...prev, channelId: event.target.value }))}
            >
              <option value="">Pick a channel</option>
              {textChannels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  #{channel.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ds-field">
            Duration
            <select
              value={form.durationMinutes}
              onChange={(event) => setForm((prev) => ({ ...prev, durationMinutes: event.target.value }))}
            >
              {DURATION_PRESETS.map((preset) => (
                <option key={preset.minutes} value={String(preset.minutes)}>
                  {preset.label}
                </option>
              ))}
              <option value="custom">Custom (minutes)</option>
            </select>
          </label>
          {form.durationMinutes === "custom" ? (
            <label className="ds-field">
              Duration in minutes
              <input
                type="number"
                min={1}
                max={43200}
                value={form.customDuration}
                onChange={(event) => setForm((prev) => ({ ...prev, customDuration: event.target.value }))}
              />
            </label>
          ) : null}
          <label className="ds-field">
            Winners
            <input
              type="number"
              min={1}
              max={50}
              step={1}
              value={form.winnerCount}
              onChange={(event) => setForm((prev) => ({ ...prev, winnerCount: event.target.value }))}
            />
          </label>
          <label className="ds-field">
            Starts
            <select
              value={form.startDelayMinutes}
              onChange={(event) => setForm((prev) => ({ ...prev, startDelayMinutes: event.target.value }))}
            >
              <option value="0">Right now</option>
              <option value="60">In 1 hour</option>
              <option value="1440">In 1 day</option>
              <option value="10080">In 1 week</option>
            </select>
          </label>
          <label className="ds-field">
            Entry requirement
            <select
              value={form.requirement}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, requirement: event.target.value as typeof prev.requirement }))
              }
            >
              <option value="anyone">Anyone</option>
              <option value="role">A role</option>
              <option value="level">Minimum Dank level</option>
            </select>
          </label>
          {form.requirement === "role" ? (
            <label className="ds-field">
              Required role
              <select
                value={form.requiredRoleId}
                onChange={(event) => setForm((prev) => ({ ...prev, requiredRoleId: event.target.value }))}
              >
                <option value="">Pick a role</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {form.requirement === "level" ? (
            <label className="ds-field">
              Minimum level
              <input
                type="number"
                min={1}
                max={1000}
                step={1}
                value={form.minLevel}
                onChange={(event) => setForm((prev) => ({ ...prev, minLevel: event.target.value }))}
              />
            </label>
          ) : null}
          <label className="ds-field">
            Winner role (optional)
            <select
              value={form.winnerRoleId}
              onChange={(event) => setForm((prev) => ({ ...prev, winnerRoleId: event.target.value }))}
            >
              <option value="">No role</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Toggle
          label="DM the winners"
          hint="Winners get a direct message naming their prize. Closed DMs are skipped quietly — the channel announcement still names them."
          value={form.dmWinners}
          onChange={(next) => setForm((prev) => ({ ...prev, dmWinners: next }))}
        />
        <div className="ds-lvl-list-head">Ignored roles — holders can&apos;t enter</div>
        <div className="ds-lvl-checks">
          {roles.length ? (
            roles.map((role) => (
              <label key={role.id} className="ds-lvl-check">
                <input
                  type="checkbox"
                  checked={form.ignoredRoleIds.includes(role.id)}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      ignoredRoleIds: event.target.checked
                        ? [...prev.ignoredRoleIds, role.id]
                        : prev.ignoredRoleIds.filter((id) => id !== role.id),
                    }))
                  }
                />
                <span>{role.name}</span>
              </label>
            ))
          ) : (
            <p className="ds-lvl-note">Role list unavailable — no ignored roles will be set.</p>
          )}
        </div>
        <div className="ds-lvl-list-head">Bonus entries by role</div>
        {form.bonusRows.map((row, index) => (
          <div key={index} className="ds-lvl-edit-row">
            <select
              className="ds-lvl-role-input"
              value={row.roleId}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  bonusRows: prev.bonusRows.map((item, i) => (i === index ? { ...item, roleId: event.target.value } : item)),
                }))
              }
            >
              <option value="">Pick a role</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <input
              className="ds-lvl-level-input"
              type="number"
              min={1}
              max={10}
              step={1}
              placeholder="+entries"
              value={row.bonus}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  bonusRows: prev.bonusRows.map((item, i) => (i === index ? { ...item, bonus: event.target.value } : item)),
                }))
              }
            />
            <button
              type="button"
              className="ds-btn"
              onClick={() =>
                setForm((prev) => ({ ...prev, bonusRows: prev.bonusRows.filter((_, i) => i !== index) }))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="ds-btn"
          onClick={() => setForm((prev) => ({ ...prev, bonusRows: [...prev.bonusRows, { roleId: "", bonus: "1" }] }))}
        >
          Add bonus role
        </button>
        <div className="ds-lvl-foot">
          <button
            type="button"
            className="ds-btn primary"
            disabled={creating || !form.prize.trim() || !form.channelId}
            onClick={() => void create()}
          >
            {creating ? "Creating…" : "Create giveaway"}
          </button>
        </div>
      </section>
    </div>
  );
}
