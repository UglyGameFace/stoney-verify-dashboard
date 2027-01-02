"use client";

import { useCallback, useEffect, useState } from "react";
import type { EconomySettings, EconomySnapshot } from "@/lib/economyLive";

// Engagement → Economy. Reads and writes go through the bot
// (economy_snapshot / economy_update_settings commands): settings live
// in the bot's guild config (economy_settings_v1), balances in its
// Postgres. Every save is verified by the bot's read-back before this
// page says "Saved".
//
// The mockup's Economy card leads: the on/off switch, the currency
// name, the daily bonus, and Top balances — those come first here.
// The bot's remaining real rules (weekly, work, pay, gambling) follow
// in their own groups. One mockup control has no bot equivalent and
// is stated as a note instead of faked: coins dripping in alongside
// XP is built into the bot whenever the economy is on — there is no
// separate switch for it.

type LoadState = "loading" | "ready" | "unavailable";
type SaveStatus = { kind: "saved" | "error"; text: string } | null;

type Draft = {
  enabled: boolean;
  currencyName: string;
  dailyAmount: string;
  earnAmount: string;
  weeklyAmount: string;
  workMinAmount: string;
  workMaxAmount: string;
  workCooldownSeconds: string;
  payCap: string;
  payCooldownSeconds: string;
  gamblingEnabled: boolean;
  maxBet: string;
};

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

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function fmtCooldown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds === 0) return "No cooldown";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes) return `${minutes}m`;
  return `${seconds}s`;
}

export default function EngagementEconomy() {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<EconomySnapshot | null>(null);
  const [draft, setDraft] = useState<Draft>({
    enabled: false,
    currencyName: "coins",
    dailyAmount: "100",
    earnAmount: "10",
    weeklyAmount: "700",
    workMinAmount: "30",
    workMaxAmount: "100",
    workCooldownSeconds: "3600",
    payCap: "500",
    payCooldownSeconds: "60",
    gamblingEnabled: true,
    maxBet: "500",
  });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(null);

  const seed = useCallback((settings: EconomySettings) => {
    setDraft({
      enabled: settings.enabled,
      currencyName: settings.currencyName,
      dailyAmount: String(settings.dailyAmount),
      earnAmount: String(settings.earnAmount),
      weeklyAmount: String(settings.weeklyAmount),
      workMinAmount: String(settings.workMinAmount),
      workMaxAmount: String(settings.workMaxAmount),
      workCooldownSeconds: String(settings.workCooldownSeconds),
      payCap: String(settings.payCap),
      payCooldownSeconds: String(settings.payCooldownSeconds),
      gamblingEnabled: settings.gamblingEnabled,
      maxBet: String(settings.maxBet),
    });
  }, []);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/economy", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: EconomySnapshot;
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The economy snapshot could not be loaded.");
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      seed(json.snapshot.settings);
      setState("ready");
    } catch {
      setError("The economy snapshot could not be loaded.");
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
      const res = await fetch("/api/dashboard/economy", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patch: {
            enabled: draft.enabled,
            currency_name: draft.currencyName,
            daily_amount: Number(draft.dailyAmount),
            earn_amount: Number(draft.earnAmount),
            weekly_amount: Number(draft.weeklyAmount),
            work_min_amount: Number(draft.workMinAmount),
            work_max_amount: Number(draft.workMaxAmount),
            work_cooldown_seconds: Number(draft.workCooldownSeconds),
            pay_cap: Number(draft.payCap),
            pay_cooldown_seconds: Number(draft.payCooldownSeconds),
            gambling_enabled: draft.gamblingEnabled,
            max_bet: Number(draft.maxBet),
          },
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        settings?: EconomySettings;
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
      <p className="ds-landing-note" role="status">
        <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s economy…
      </p>
    );
  }

  if (state === "unavailable" || !snapshot) {
    return (
      <div className="ds-landing-error" role="alert">
        <p className="ds-landing-error-title">Economy couldn&apos;t load</p>
        <p className="ds-landing-error-cause">{error}</p>
        <p className="ds-landing-error-cause">
          Nothing here is guessed — when the bot answers, this page shows its real settings and balances.
        </p>
        <div className="ds-landing-error-actions">
          <button type="button" className="ds-btn primary" onClick={() => void load()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const settings = snapshot.settings;
  const bounds = snapshot.bounds;
  const currency = settings.currencyName;

  return (
    <div className="ds-eng-grid">
      <section className="ds-card" aria-label="Economy settings">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Economy</h3>
            <div className="ds-card-sub">
              {settings.enabled
                ? "On — members earn and spend the server currency"
                : "Off by default — earning only works while leveling is on"}
            </div>
          </div>
          <span className={`ds-tag ${settings.enabled ? "on" : ""}`}>{settings.enabled ? "On" : "Off"}</span>
        </div>
        <Toggle
          label="Economy"
          hint="The master switch. While it's off, nobody earns, spends, or gambles the currency."
          value={draft.enabled}
          onChange={(next) => setDraft((prev) => ({ ...prev, enabled: next }))}
        />
        <div className="ds-prot-fields">
          <label className="ds-field">
            Currency name
            <input
              type="text"
              maxLength={bounds.currencyNameMaxLength}
              value={draft.currencyName}
              onChange={(event) => setDraft((prev) => ({ ...prev, currencyName: event.target.value }))}
            />
            <span className="ds-lvl-hint">What the currency is called everywhere it appears.</span>
          </label>
          <label className="ds-field">
            Daily bonus
            <input
              type="number"
              min={bounds.dailyAmount[0]}
              max={bounds.dailyAmount[1]}
              step={1}
              value={draft.dailyAmount}
              onChange={(event) => setDraft((prev) => ({ ...prev, dailyAmount: event.target.value }))}
            />
            <span className="ds-lvl-hint">Paid once a day when a member claims it.</span>
          </label>
          <label className="ds-field">
            Weekly bonus
            <input
              type="number"
              min={bounds.weeklyAmount[0]}
              max={bounds.weeklyAmount[1]}
              step={1}
              value={draft.weeklyAmount}
              onChange={(event) => setDraft((prev) => ({ ...prev, weeklyAmount: event.target.value }))}
            />
            <span className="ds-lvl-hint">The bigger once-a-week claim.</span>
          </label>
          <label className="ds-field">
            Earn amount
            <input
              type="number"
              min={bounds.earnAmount[0]}
              max={bounds.earnAmount[1]}
              step={1}
              value={draft.earnAmount}
              onChange={(event) => setDraft((prev) => ({ ...prev, earnAmount: event.target.value }))}
            />
            <span className="ds-lvl-hint">What the earn action pays each time a member uses it.</span>
          </label>
        </div>
        <p className="ds-lvl-note">
          Coins also drip in alongside XP while the economy is on — that&apos;s built into the bot, not a
          separate switch. Turning the economy on starts everyone at zero. Nothing here touches real money.
        </p>
        <div className="ds-lvl-list-head">Work</div>
        <div className="ds-prot-fields">
          <label className="ds-field">
            Work pays at least
            <input
              type="number"
              min={bounds.workAmount[0]}
              max={bounds.workAmount[1]}
              step={1}
              value={draft.workMinAmount}
              onChange={(event) => setDraft((prev) => ({ ...prev, workMinAmount: event.target.value }))}
            />
          </label>
          <label className="ds-field">
            Work pays at most
            <input
              type="number"
              min={bounds.workAmount[0]}
              max={bounds.workAmount[1]}
              step={1}
              value={draft.workMaxAmount}
              onChange={(event) => setDraft((prev) => ({ ...prev, workMaxAmount: event.target.value }))}
            />
            <span className="ds-lvl-hint">Each work shift pays a random amount in this range.</span>
          </label>
          <label className="ds-field">
            Work cooldown (seconds)
            <input
              type="number"
              min={bounds.workCooldownSeconds[0]}
              max={bounds.workCooldownSeconds[1]}
              step={1}
              value={draft.workCooldownSeconds}
              onChange={(event) => setDraft((prev) => ({ ...prev, workCooldownSeconds: event.target.value }))}
            />
            <span className="ds-lvl-hint">
              Currently {fmtCooldown(Number(draft.workCooldownSeconds) || 0)} between shifts.
            </span>
          </label>
        </div>
        <div className="ds-lvl-list-head">Paying other members</div>
        <div className="ds-prot-fields">
          <label className="ds-field">
            Pay cap
            <input
              type="number"
              min={bounds.payCap[0]}
              max={bounds.payCap[1]}
              step={1}
              value={draft.payCap}
              onChange={(event) => setDraft((prev) => ({ ...prev, payCap: event.target.value }))}
            />
            <span className="ds-lvl-hint">The most one member can send another in a single payment.</span>
          </label>
          <label className="ds-field">
            Pay cooldown (seconds)
            <input
              type="number"
              min={bounds.payCooldownSeconds[0]}
              max={bounds.payCooldownSeconds[1]}
              step={1}
              value={draft.payCooldownSeconds}
              onChange={(event) => setDraft((prev) => ({ ...prev, payCooldownSeconds: event.target.value }))}
            />
            <span className="ds-lvl-hint">
              Currently {fmtCooldown(Number(draft.payCooldownSeconds) || 0)} between payments.
            </span>
          </label>
        </div>
        <div className="ds-lvl-list-head">Gambling</div>
        <Toggle
          label="Gambling"
          hint="Coin-flip and slot-style games that wager the server currency."
          value={draft.gamblingEnabled}
          onChange={(next) => setDraft((prev) => ({ ...prev, gamblingEnabled: next }))}
        />
        <div className="ds-prot-fields">
          <label className="ds-field">
            Max bet
            <input
              type="number"
              min={bounds.maxBet[0]}
              max={bounds.maxBet[1]}
              step={1}
              value={draft.maxBet}
              onChange={(event) => setDraft((prev) => ({ ...prev, maxBet: event.target.value }))}
            />
            <span className="ds-lvl-hint">The largest single wager a member can place.</span>
          </label>
        </div>
        <div className="ds-lvl-foot">
          <button type="button" className="ds-btn primary" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          {status ? (
            <span className={`ds-lvl-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
              {status.text}
            </span>
          ) : null}
        </div>
      </section>

      <section className="ds-card" aria-label="Top balances">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Top balances</h3>
            <div className="ds-card-sub">
              {snapshot.balancesAvailable
                ? `${fmt(snapshot.totals.accounts)} account${snapshot.totals.accounts === 1 ? "" : "s"} · ${fmt(snapshot.totals.circulation)} ${currency} in circulation`
                : "Balances live in the bot's store"}
            </div>
          </div>
        </div>
        {!snapshot.balancesAvailable ? (
          <p className="ds-empty-note">
            <strong>Balances aren&apos;t reachable right now.</strong> The settings on this page are the
            bot&apos;s real ones; the balance store couldn&apos;t be read this time.
          </p>
        ) : snapshot.leaderboard.length === 0 ? (
          <p className="ds-empty-note">
            <strong>No balances yet.</strong> When the economy is on and members start earning, the top
            holders show up here.
          </p>
        ) : (
          <div className="ds-lvl-board">
            {snapshot.leaderboard.map((row) => (
              <div key={row.userId} className="ds-lvl-leader-row">
                <span className="ds-lvl-rank">{row.rank}</span>
                <span className="ds-lvl-leader-main">
                  <span className="ds-lvl-leader-name">{row.name || `member ${row.userId}`}</span>
                </span>
                <span className="ds-lvl-leader-meta">
                  {fmt(row.balance)} {currency}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
