"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ANNOUNCE_MODE_LABELS,
  type GuildChannelOption,
  type GuildRoleOption,
  type LevelingSettings,
  type LevelingSnapshot,
} from "@/lib/levelingLive";
import EngagementStarboard from "@/components/dashboard/EngagementStarboard";
import EngagementGiveaways from "@/components/dashboard/EngagementGiveaways";

// Engagement (revamp Slices 4–5) — the mockup's five section chips.
// Leveling (Slice 4), Starboard and Giveaways (Slice 5) are wired for
// real; Social alerts and Economy stay as honest planned states until
// their slices land. Leveling reads and writes go through the bot
// (leveling_snapshot / leveling_update_settings commands): settings
// live in the bot's guild config, XP rows in its Postgres. Every save
// is verified by the bot's read-back before this page says "Saved" —
// a mismatch shows the fields that didn't stick and adopts what the
// bot actually has. Starboard and Giveaways are self-contained tabs
// (EngagementStarboard / EngagementGiveaways) with their own bot
// round-trips, mounted when their chip is picked.

type Tab = "leveling" | "alerts" | "starboard" | "giveaways" | "economy";
type LoadState = "loading" | "ready" | "unavailable";
type SectionStatus = { kind: "saved" | "error"; text: string } | null;

const TABS: { id: Tab; label: string; mobileLabel: string }[] = [
  { id: "leveling", label: "Leveling", mobileLabel: "Leveling" },
  { id: "alerts", label: "Social alerts", mobileLabel: "Alerts" },
  { id: "starboard", label: "Starboard", mobileLabel: "Starboard" },
  { id: "giveaways", label: "Giveaways", mobileLabel: "Giveaways" },
  { id: "economy", label: "Economy", mobileLabel: "Economy" },
];

const PLANNED: Partial<Record<Tab, { title: string; copy: string }>> = {
  alerts: {
    title: "Social alerts",
    copy: "RSS, YouTube, Twitch, and Bluesky feeds posting into your announcement channels, each with its own message and ping role.",
  },
  economy: {
    title: "Economy",
    copy: "The server currency switch, earning rules, and balances. Off by default in the bot until a server turns it on.",
  },
};

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function fmtDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m`;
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

function SectionFoot({
  section,
  saving,
  status,
  onSave,
  saveLabel = "Save",
}: {
  section: string;
  saving: string | null;
  status: SectionStatus;
  onSave: () => void;
  saveLabel?: string;
}) {
  return (
    <div className="ds-lvl-foot">
      <button type="button" className="ds-btn primary" onClick={onSave} disabled={saving === section}>
        {saving === section ? "Saving…" : saveLabel}
      </button>
      {status ? (
        <span className={`ds-lvl-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
          {status.text}
        </span>
      ) : null}
    </div>
  );
}

export default function EngagementClient({ guildId }: { guildId: string }) {
  const [tab, setTab] = useState<Tab>("leveling");
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<LevelingSnapshot | null>(null);
  const [channels, setChannels] = useState<GuildChannelOption[]>([]);
  const [roles, setRoles] = useState<GuildRoleOption[]>([]);

  // Per-section drafts, seeded from the snapshot's settings.
  const [core, setCore] = useState({ enabled: false, voice: "5", multiplier: "1" });
  const [rewards, setRewards] = useState<{
    rows: { level: string; roleId: string }[];
    statrows: { level: string; roleId: string }[];
    mode: "stack" | "replace";
    removeOnDrop: boolean;
  }>({ rows: [], statrows: [], mode: "stack", removeOnDrop: false });
  const [noxp, setNoxp] = useState<{
    channelIds: string[];
    roleIds: string[];
    channelMults: { targetId: string; multiplier: string }[];
    roleMults: { targetId: string; multiplier: string }[];
  }>({ channelIds: [], roleIds: [], channelMults: [], roleMults: [] });
  const [announce, setAnnounce] = useState<{
    mode: LevelingSettings["announceMode"];
    channelId: string;
    message: string;
    pack: string;
    rankColor: string;
    overrides: { level: string; text: string }[];
  }>({ mode: "channel", channelId: "", message: "", pack: "general", rankColor: "", overrides: [] });

  const [saving, setSaving] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, SectionStatus>>({});
  const seededFor = useRef<string>("");

  const seedSection = useCallback((section: string, settings: LevelingSettings) => {
    if (section === "core") {
      setCore({
        enabled: settings.enabled,
        voice: String(settings.voiceXpPerMinute),
        multiplier: String(settings.globalMultiplier),
      });
    } else if (section === "rewards") {
      setRewards({
        rows: settings.rewards.map((row) => ({ level: String(row.level), roleId: row.roleId })),
        statrows: settings.statroles.map((row) => ({ level: String(row.level), roleId: row.roleId })),
        mode: settings.rewardMode,
        removeOnDrop: settings.removeRewardsOnDrop,
      });
    } else if (section === "noxp") {
      setNoxp({
        channelIds: [...settings.noXpChannelIds],
        roleIds: [...settings.noXpRoleIds],
        channelMults: settings.channelMultipliers.map((row) => ({
          targetId: row.targetId,
          multiplier: String(row.multiplier),
        })),
        roleMults: settings.roleMultipliers.map((row) => ({
          targetId: row.targetId,
          multiplier: String(row.multiplier),
        })),
      });
    } else if (section === "announce") {
      setAnnounce({
        mode: settings.announceMode,
        channelId: settings.announceChannelId || "",
        message: settings.announceMessage,
        pack: settings.announcePack,
        rankColor: settings.rankCardColor,
        overrides: settings.levelAnnounceMessages.map((row) => ({ level: String(row.level), text: row.text })),
      });
    }
  }, []);

  const seedAll = useCallback(
    (settings: LevelingSettings) => {
      for (const section of ["core", "rewards", "noxp", "announce"]) seedSection(section, settings);
    },
    [seedSection]
  );

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/leveling", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: LevelingSnapshot;
        channels?: GuildChannelOption[];
        roles?: GuildRoleOption[];
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The leveling snapshot could not be loaded.");
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setChannels(json.channels || []);
      setRoles(json.roles || []);
      seedAll(json.snapshot.settings);
      seededFor.current = guildId;
      setState("ready");
    } catch {
      setError("The leveling snapshot could not be loaded.");
      setState("unavailable");
    }
  }, [guildId, seedAll]);

  useEffect(() => {
    void load();
  }, [load]);

  const channelName = useCallback(
    (id: string) => channels.find((channel) => channel.id === id)?.name || null,
    [channels]
  );
  const roleName = useCallback((id: string) => roles.find((role) => role.id === id)?.name || null, [roles]);

  const saveSection = useCallback(
    async (section: string, patch: Record<string, unknown>) => {
      setSaving(section);
      setStatuses((prev) => ({ ...prev, [section]: null }));
      try {
        const res = await fetch("/api/dashboard/leveling", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patch }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          settings?: LevelingSettings;
        } | null;
        if (json?.settings) {
          const next = json.settings;
          setSnapshot((prev) => (prev ? { ...prev, settings: next } : prev));
          seedSection(section, next);
        }
        if (res.ok && json?.ok) {
          setStatuses((prev) => ({
            ...prev,
            [section]: { kind: "saved", text: "Saved — the bot read it back and it matches." },
          }));
        } else {
          setStatuses((prev) => ({
            ...prev,
            [section]: { kind: "error", text: json?.error || "The save failed. Nothing was claimed." },
          }));
        }
      } catch {
        setStatuses((prev) => ({
          ...prev,
          [section]: { kind: "error", text: "The save could not reach the server. Try again." },
        }));
      } finally {
        setSaving(null);
      }
    },
    [seedSection]
  );

  const settings = snapshot?.settings || null;

  const roleOptions = useMemo(
    () => (selected: string) => {
      const options = roles.map((role) => ({ id: role.id, label: role.name }));
      if (selected && !options.some((option) => option.id === selected)) {
        options.unshift({ id: selected, label: `role ${selected} (not in list)` });
      }
      return options;
    },
    [roles]
  );

  const planned = PLANNED[tab] || null;

  return (
    <div className="ds-lvl">
      <div className="ds-page-head">
        <div className="ds-mono">Community</div>
        <h1>Engagement</h1>
        <p>Five community systems that used to live only in Discord commands — leveling, alerts, starboard, giveaways, and economy, each with real settings.</p>
      </div>

      <div className="ds-ana-chips" role="group" aria-label="Engagement sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`ds-ana-chip ${tab === item.id ? "on" : ""}`}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            <span className="ds-only-desktop">{item.label}</span>
            <span className="ds-only-mobile">{item.mobileLabel}</span>
          </button>
        ))}
      </div>

      {planned ? (
        <section className="ds-card" aria-label={`${planned.title} status`}>
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">{planned.title}</h3>
              <div className="ds-card-sub">{planned.copy}</div>
            </div>
            <span className="ds-tag">In this revamp</span>
          </div>
          <p className="ds-empty-note">
            <strong>Designed and approved — wiring lands in a later slice.</strong> Today this is managed
            from the bot in Discord: run <strong>/dank</strong> and open the Engagement sections there.
            Nothing is switched off; the dashboard page is what&apos;s still being built.
          </p>
        </section>
      ) : null}

      {tab === "starboard" ? <EngagementStarboard /> : null}

      {tab === "giveaways" ? <EngagementGiveaways /> : null}

      {tab === "leveling" && state === "loading" ? (
        <p className="ds-landing-note" role="status">
          <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s leveling…
        </p>
      ) : null}

      {tab === "leveling" && state === "unavailable" ? (
        <div className="ds-landing-error" role="alert">
          <p className="ds-landing-error-title">Leveling couldn&apos;t load</p>
          <p className="ds-landing-error-cause">{error}</p>
          <p className="ds-landing-error-cause">
            Nothing here is guessed — when the bot answers, this page shows its real settings and leaderboard.
          </p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn primary" onClick={() => void load()}>
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {tab === "leveling" && state === "ready" && snapshot && settings ? (
        <div className="ds-lvl-grid">
          {/* core settings */}
          <section className="ds-card ds-lvl-core" aria-label="Leveling and XP">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">Leveling &amp; XP</h3>
                <div className="ds-card-sub">
                  {settings.enabled ? "Leveling is on for this server" : "Leveling is off — earning only works while it's on"}
                </div>
              </div>
              <span className={`ds-tag ${settings.enabled ? "on" : ""}`}>{settings.enabled ? "On" : "Off"}</span>
            </div>
            <Toggle
              label="Leveling"
              hint="Members earn XP from messages and voice while this is on."
              value={core.enabled}
              onChange={(next) => setCore((prev) => ({ ...prev, enabled: next }))}
            />
            <div className="ds-lvl-fixed">
              <span>XP per message</span>
              <strong>
                {settings.messageXp.min}–{settings.messageXp.max} XP
              </strong>
              <span className="ds-lvl-fixed-note">
                Fixed in the bot — one award per member per {settings.messageXp.cooldownSeconds} seconds. Not a
                per-server setting, so it isn&apos;t an editor here.
              </span>
            </div>
            <div className="ds-prot-fields">
              <label className="ds-field">
                Voice XP per minute
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={core.voice}
                  onChange={(event) => setCore((prev) => ({ ...prev, voice: event.target.value }))}
                />
                <span className="ds-lvl-hint">Per minute in voice. 0 turns voice XP off.</span>
              </label>
              <label className="ds-field">
                Server multiplier
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.1}
                  value={core.multiplier}
                  onChange={(event) => setCore((prev) => ({ ...prev, multiplier: event.target.value }))}
                />
                <span className="ds-lvl-hint">Multiplies every award (0–5×). Channel and role multipliers override it.</span>
              </label>
            </div>
            <SectionFoot
              section="core"
              saving={saving}
              status={statuses.core || null}
              onSave={() =>
                void saveSection("core", {
                  enabled: core.enabled,
                  voice_xp_per_minute: Math.trunc(Number(core.voice) || 0),
                  global_multiplier: Number(core.multiplier) || 0,
                })
              }
            />
          </section>

          {/* leaderboard */}
          <section className="ds-card ds-lvl-board" aria-label="Leaderboard">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">Leaderboard</h3>
                <div className="ds-card-sub">Message + voice XP combined</div>
              </div>
            </div>
            {!snapshot.leaderboardAvailable ? (
              <p className="ds-empty-note">
                <strong>Leaderboard storage isn&apos;t answering right now.</strong> The settings on this page
                still load and save normally — XP rows live in a different store.
              </p>
            ) : snapshot.leaderboard.length ? (
              snapshot.leaderboard.map((entry) => (
                <div key={entry.userId} className="ds-lvl-leader-row">
                  <span className="ds-lvl-rank">{entry.rank}</span>
                  <span className="ds-lvl-leader-main">
                    <span className="ds-lvl-leader-name">{entry.name || `member ${entry.userId}`}</span>
                    <span className="ds-lvl-bar" aria-hidden="true">
                      <span style={{ width: `${entry.progressPct}%` }} />
                    </span>
                  </span>
                  <span className="ds-lvl-leader-meta">
                    Level {entry.level} · {fmt(entry.xp)} XP
                    <span className="ds-lvl-leader-sub">{entry.progressPct}% to next</span>
                  </span>
                </div>
              ))
            ) : (
              <p className="ds-empty-note">
                <strong>No ranked members yet.</strong> As members chat and spend time in voice, they land
                here with real XP — nothing is backfilled or invented.
              </p>
            )}
          </section>

          {/* reward roles */}
          <section className="ds-card ds-lvl-rewards" aria-label="Reward roles">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">Reward roles</h3>
                <div className="ds-card-sub">Roles the bot grants as members level up</div>
              </div>
            </div>
            <div className="ds-prot-fields">
              <label className="ds-field">
                When a member earns several reward roles
                <select
                  value={rewards.mode}
                  onChange={(event) =>
                    setRewards((prev) => ({ ...prev, mode: event.target.value as "stack" | "replace" }))
                  }
                >
                  <option value="stack">Keep them all (stack)</option>
                  <option value="replace">Keep only the highest (replace)</option>
                </select>
              </label>
            </div>
            <Toggle
              label="Take rewards back on level drop"
              hint="When staff remove XP and a member falls below a reward level, remove that reward role too."
              value={rewards.removeOnDrop}
              onChange={(next) => setRewards((prev) => ({ ...prev, removeOnDrop: next }))}
            />
            <div className="ds-lvl-list-head">Level rewards — one role per level</div>
            {rewards.rows.length ? (
              rewards.rows.map((row, index) => (
                <div key={index} className="ds-lvl-edit-row">
                  <label className="ds-lvl-level-input">
                    Level
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={row.level}
                      onChange={(event) =>
                        setRewards((prev) => ({
                          ...prev,
                          rows: prev.rows.map((r, i) => (i === index ? { ...r, level: event.target.value } : r)),
                        }))
                      }
                    />
                  </label>
                  <label className="ds-lvl-role-input">
                    Role
                    <select
                      value={row.roleId}
                      onChange={(event) =>
                        setRewards((prev) => ({
                          ...prev,
                          rows: prev.rows.map((r, i) => (i === index ? { ...r, roleId: event.target.value } : r)),
                        }))
                      }
                    >
                      <option value="">Choose a role…</option>
                      {roleOptions(row.roleId).map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ds-btn small"
                    onClick={() =>
                      setRewards((prev) => ({ ...prev, rows: prev.rows.filter((_, i) => i !== index) }))
                    }
                  >
                    Remove
                  </button>
                </div>
              ))
            ) : (
              <p className="ds-lvl-note">No level rewards yet — add the first one below.</p>
            )}
            <button
              type="button"
              className="ds-btn small"
              onClick={() =>
                setRewards((prev) => ({ ...prev, rows: [...prev.rows, { level: "5", roleId: "" }] }))
              }
            >
              Add a level reward
            </button>
            <div className="ds-lvl-list-head">Statroles — hold a role at or above a level</div>
            {rewards.statrows.length ? (
              rewards.statrows.map((row, index) => (
                <div key={index} className="ds-lvl-edit-row">
                  <label className="ds-lvl-level-input">
                    Level +
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={row.level}
                      onChange={(event) =>
                        setRewards((prev) => ({
                          ...prev,
                          statrows: prev.statrows.map((r, i) =>
                            i === index ? { ...r, level: event.target.value } : r
                          ),
                        }))
                      }
                    />
                  </label>
                  <label className="ds-lvl-role-input">
                    Role
                    <select
                      value={row.roleId}
                      onChange={(event) =>
                        setRewards((prev) => ({
                          ...prev,
                          statrows: prev.statrows.map((r, i) =>
                            i === index ? { ...r, roleId: event.target.value } : r
                          ),
                        }))
                      }
                    >
                      <option value="">Choose a role…</option>
                      {roleOptions(row.roleId).map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ds-btn small"
                    onClick={() =>
                      setRewards((prev) => ({
                        ...prev,
                        statrows: prev.statrows.filter((_, i) => i !== index),
                      }))
                    }
                  >
                    Remove
                  </button>
                </div>
              ))
            ) : (
              <p className="ds-lvl-note">No statroles yet.</p>
            )}
            <button
              type="button"
              className="ds-btn small"
              onClick={() =>
                setRewards((prev) => ({ ...prev, statrows: [...prev.statrows, { level: "10", roleId: "" }] }))
              }
            >
              Add a statrole
            </button>
            <SectionFoot
              section="rewards"
              saving={saving}
              status={statuses.rewards || null}
              onSave={() => {
                const rewardsMap: Record<string, number> = {};
                for (const row of rewards.rows) {
                  const level = Math.trunc(Number(row.level));
                  if (level >= 2 && row.roleId) rewardsMap[String(level)] = Number(row.roleId);
                }
                const statroles = rewards.statrows
                  .map((row) => ({ level: Math.trunc(Number(row.level)), role_id: Number(row.roleId) }))
                  .filter((row) => row.level >= 2 && row.role_id);
                void saveSection("rewards", {
                  rewards: rewardsMap,
                  statroles,
                  reward_mode: rewards.mode,
                  remove_rewards_on_drop: rewards.removeOnDrop,
                });
              }}
            />
          </section>

          {/* announcements */}
          <section className="ds-card ds-lvl-announce" aria-label="Level-up announcements">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">Level-up announcements</h3>
                <div className="ds-card-sub">Where level-ups post, and what they say</div>
              </div>
            </div>
            <div className="ds-prot-fields">
              <label className="ds-field">
                Where announcements go
                <select
                  value={announce.mode}
                  onChange={(event) =>
                    setAnnounce((prev) => ({ ...prev, mode: event.target.value as LevelingSettings["announceMode"] }))
                  }
                >
                  {(Object.keys(ANNOUNCE_MODE_LABELS) as LevelingSettings["announceMode"][]).map((mode) => (
                    <option key={mode} value={mode}>
                      {ANNOUNCE_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
              {announce.mode === "custom" ? (
                <label className="ds-field">
                  Announcement channel
                  <select
                    value={announce.channelId}
                    onChange={(event) => setAnnounce((prev) => ({ ...prev, channelId: event.target.value }))}
                  >
                    <option value="">Choose a channel…</option>
                    {channels
                      .filter((channel) => channel.kind !== "voice")
                      .map((channel) => (
                        <option key={channel.id} value={channel.id}>
                          #{channel.name}
                        </option>
                      ))}
                    {announce.channelId &&
                    !channels.some((channel) => channel.id === announce.channelId) ? (
                      <option value={announce.channelId}>channel {announce.channelId} (not in list)</option>
                    ) : null}
                  </select>
                </label>
              ) : null}
              <label className="ds-field">
                Message pack
                <select
                  value={announce.pack}
                  onChange={(event) => setAnnounce((prev) => ({ ...prev, pack: event.target.value }))}
                >
                  {snapshot.packs.length ? (
                    snapshot.packs.map((pack) => (
                      <option key={pack.key} value={pack.key}>
                        {pack.label} ({pack.size} messages)
                      </option>
                    ))
                  ) : (
                    <option value={announce.pack}>{settings.announcePackLabel || announce.pack}</option>
                  )}
                </select>
                <span className="ds-lvl-hint">
                  Ready-made level-up lines, rotated so none repeats until every one has been used. The
                  pack for this server is currently {settings.announcePackLabel || settings.announcePack}.
                </span>
              </label>
              <label className="ds-field">
                Rank card accent
                <select
                  value={announce.rankColor}
                  onChange={(event) => setAnnounce((prev) => ({ ...prev, rankColor: event.target.value }))}
                >
                  <option value="">Default look</option>
                  {snapshot.rankCardColors.map((color) => (
                    <option key={color.key} value={color.key}>
                      {color.label}
                    </option>
                  ))}
                  {announce.rankColor &&
                  !snapshot.rankCardColors.some((color) => color.key === announce.rankColor) ? (
                    <option value={announce.rankColor}>{announce.rankColor}</option>
                  ) : null}
                </select>
              </label>
            </div>
            <label className="ds-field ds-lvl-message">
              Custom message (optional)
              <textarea
                rows={3}
                maxLength={500}
                value={announce.message}
                placeholder="Leave empty to use the message pack. Placeholders: {user} {level} {server}"
                onChange={(event) => setAnnounce((prev) => ({ ...prev, message: event.target.value }))}
              />
              <span className="ds-lvl-hint">A custom message beats the pack. Per-level messages below beat both.</span>
            </label>
            <div className="ds-lvl-list-head">Per-level messages</div>
            {announce.overrides.length ? (
              announce.overrides.map((row, index) => (
                <div key={index} className="ds-lvl-edit-row">
                  <label className="ds-lvl-level-input">
                    Level
                    <input
                      type="number"
                      min={2}
                      max={1000}
                      value={row.level}
                      onChange={(event) =>
                        setAnnounce((prev) => ({
                          ...prev,
                          overrides: prev.overrides.map((r, i) =>
                            i === index ? { ...r, level: event.target.value } : r
                          ),
                        }))
                      }
                    />
                  </label>
                  <label className="ds-lvl-role-input">
                    Message
                    <input
                      type="text"
                      maxLength={500}
                      value={row.text}
                      onChange={(event) =>
                        setAnnounce((prev) => ({
                          ...prev,
                          overrides: prev.overrides.map((r, i) =>
                            i === index ? { ...r, text: event.target.value } : r
                          ),
                        }))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="ds-btn small"
                    onClick={() =>
                      setAnnounce((prev) => ({
                        ...prev,
                        overrides: prev.overrides.filter((_, i) => i !== index),
                      }))
                    }
                  >
                    Remove
                  </button>
                </div>
              ))
            ) : (
              <p className="ds-lvl-note">No per-level messages — the pack or custom message speaks for every level.</p>
            )}
            <button
              type="button"
              className="ds-btn small"
              onClick={() =>
                setAnnounce((prev) => ({ ...prev, overrides: [...prev.overrides, { level: "10", text: "" }] }))
              }
            >
              Add a per-level message
            </button>
            <SectionFoot
              section="announce"
              saving={saving}
              status={statuses.announce || null}
              onSave={() => {
                const overrides: Record<string, string> = {};
                for (const row of announce.overrides) {
                  const level = Math.trunc(Number(row.level));
                  if (level >= 2 && row.text.trim()) overrides[String(level)] = row.text.trim();
                }
                void saveSection("announce", {
                  announce_mode: announce.mode,
                  // Only sent in custom mode: leaving it out preserves the
                  // channel the bot already has stored for later.
                  ...(announce.mode === "custom"
                    ? { announce_channel_id: announce.channelId || null }
                    : {}),
                  announce_message: announce.message.trim(),
                  announce_pack: announce.pack,
                  rank_card_color: announce.rankColor,
                  level_announce_messages: overrides,
                });
              }}
            />
          </section>

          {/* no-XP + multipliers */}
          <section className="ds-card ds-lvl-noxp" aria-label="No-XP lists and multipliers">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">No-XP lists &amp; multipliers</h3>
                <div className="ds-card-sub">Where XP doesn&apos;t flow, and where it flows faster</div>
              </div>
            </div>
            <div className="ds-lvl-list-head">No-XP channels</div>
            <div className="ds-lvl-checks">
              {channels.length ? (
                channels.map((channel) => (
                  <label key={channel.id} className="ds-lvl-check">
                    <input
                      type="checkbox"
                      checked={noxp.channelIds.includes(channel.id)}
                      onChange={(event) =>
                        setNoxp((prev) => ({
                          ...prev,
                          channelIds: event.target.checked
                            ? [...prev.channelIds, channel.id]
                            : prev.channelIds.filter((id) => id !== channel.id),
                        }))
                      }
                    />
                    <span>
                      {channel.kind === "voice" ? "voice · " : "#"}
                      {channel.name}
                    </span>
                  </label>
                ))
              ) : (
                <p className="ds-lvl-note">Channel list unavailable — saved IDs still apply: {noxp.channelIds.length} set.</p>
              )}
            </div>
            <div className="ds-lvl-list-head">No-XP roles</div>
            <div className="ds-lvl-checks">
              {roles.length ? (
                roles.map((role) => (
                  <label key={role.id} className="ds-lvl-check">
                    <input
                      type="checkbox"
                      checked={noxp.roleIds.includes(role.id)}
                      onChange={(event) =>
                        setNoxp((prev) => ({
                          ...prev,
                          roleIds: event.target.checked
                            ? [...prev.roleIds, role.id]
                            : prev.roleIds.filter((id) => id !== role.id),
                        }))
                      }
                    />
                    <span>{role.name}</span>
                  </label>
                ))
              ) : (
                <p className="ds-lvl-note">Role list unavailable — saved IDs still apply: {noxp.roleIds.length} set.</p>
              )}
            </div>
            <div className="ds-lvl-list-head">Channel multipliers (beat role and server multipliers)</div>
            {noxp.channelMults.map((row, index) => (
              <div key={index} className="ds-lvl-edit-row">
                <label className="ds-lvl-role-input">
                  Channel
                  <select
                    value={row.targetId}
                    onChange={(event) =>
                      setNoxp((prev) => ({
                        ...prev,
                        channelMults: prev.channelMults.map((r, i) =>
                          i === index ? { ...r, targetId: event.target.value } : r
                        ),
                      }))
                    }
                  >
                    <option value="">Choose a channel…</option>
                    {channels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        #{channel.name}
                      </option>
                    ))}
                    {row.targetId && !channels.some((channel) => channel.id === row.targetId) ? (
                      <option value={row.targetId}>channel {row.targetId} (not in list)</option>
                    ) : null}
                  </select>
                </label>
                <label className="ds-lvl-level-input">
                  ×
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    value={row.multiplier}
                    onChange={(event) =>
                      setNoxp((prev) => ({
                        ...prev,
                        channelMults: prev.channelMults.map((r, i) =>
                          i === index ? { ...r, multiplier: event.target.value } : r
                        ),
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="ds-btn small"
                  onClick={() =>
                    setNoxp((prev) => ({
                      ...prev,
                      channelMults: prev.channelMults.filter((_, i) => i !== index),
                    }))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ds-btn small"
              onClick={() =>
                setNoxp((prev) => ({
                  ...prev,
                  channelMults: [...prev.channelMults, { targetId: "", multiplier: "2" }],
                }))
              }
            >
              Add a channel multiplier
            </button>
            <div className="ds-lvl-list-head">Role multipliers</div>
            {noxp.roleMults.map((row, index) => (
              <div key={index} className="ds-lvl-edit-row">
                <label className="ds-lvl-role-input">
                  Role
                  <select
                    value={row.targetId}
                    onChange={(event) =>
                      setNoxp((prev) => ({
                        ...prev,
                        roleMults: prev.roleMults.map((r, i) =>
                          i === index ? { ...r, targetId: event.target.value } : r
                        ),
                      }))
                    }
                  >
                    <option value="">Choose a role…</option>
                    {roleOptions(row.targetId).map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ds-lvl-level-input">
                  ×
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    value={row.multiplier}
                    onChange={(event) =>
                      setNoxp((prev) => ({
                        ...prev,
                        roleMults: prev.roleMults.map((r, i) =>
                          i === index ? { ...r, multiplier: event.target.value } : r
                        ),
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="ds-btn small"
                  onClick={() =>
                    setNoxp((prev) => ({ ...prev, roleMults: prev.roleMults.filter((_, i) => i !== index) }))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ds-btn small"
              onClick={() =>
                setNoxp((prev) => ({ ...prev, roleMults: [...prev.roleMults, { targetId: "", multiplier: "2" }] }))
              }
            >
              Add a role multiplier
            </button>
            <SectionFoot
              section="noxp"
              saving={saving}
              status={statuses.noxp || null}
              onSave={() => {
                const channelMultipliers: Record<string, number> = {};
                for (const row of noxp.channelMults) {
                  if (row.targetId) channelMultipliers[row.targetId] = Number(row.multiplier) || 0;
                }
                const roleMultipliers: Record<string, number> = {};
                for (const row of noxp.roleMults) {
                  if (row.targetId) roleMultipliers[row.targetId] = Number(row.multiplier) || 0;
                }
                void saveSection("noxp", {
                  no_xp_channel_ids: noxp.channelIds.map(Number),
                  no_xp_role_ids: noxp.roleIds.map(Number),
                  channel_multipliers: channelMultipliers,
                  role_multipliers: roleMultipliers,
                });
              }}
            />
          </section>

          {/* double XP */}
          <DoubleXpCard
            settings={settings}
            saving={saving}
            status={statuses.doublexp || null}
            onSave={(patch) => void saveSection("doublexp", patch)}
          />
        </div>
      ) : null}

      <p className="ds-landing-note ds-ana-foot">
        Leveling runs in the bot — this page reads and writes its real settings through the bot, and a save
        only counts when the bot reads the values back. Server: {guildId}.
      </p>
    </div>
  );
}

function DoubleXpCard({
  settings,
  saving,
  status,
  onSave,
}: {
  settings: LevelingSettings;
  saving: string | null;
  status: SectionStatus;
  onSave: (patch: Record<string, unknown>) => void;
}) {
  const [hours, setHours] = useState("2");
  const [multiplier, setMultiplier] = useState("2");
  const dxp = settings.doubleXp;
  return (
    <section className="ds-card ds-lvl-dxp" aria-label="Double XP event">
      <div className="ds-card-head">
        <div>
          <h3 className="ds-card-title">Double XP event</h3>
          <div className="ds-card-sub">One timed boost that multiplies every award while it runs</div>
        </div>
        {dxp?.state === "active" ? <span className="ds-tag on">On now</span> : null}
      </div>
      {dxp?.state === "active" ? (
        <>
          <p className="ds-prot-state-line">
            <strong>{dxp.multiplier}× XP</strong> — {fmtDuration(dxp.secondsRemaining)} left.
          </p>
          <SectionFoot
            section="doublexp"
            saving={saving}
            status={status}
            saveLabel="End the event now"
            onSave={() => onSave({ double_xp_action: "clear" })}
          />
        </>
      ) : dxp?.state === "scheduled" ? (
        <>
          <p className="ds-prot-state-line">
            <strong>{dxp.multiplier}× XP</strong> starts in {fmtDuration(dxp.secondsUntilStart)}.
          </p>
          <SectionFoot
            section="doublexp"
            saving={saving}
            status={status}
            saveLabel="Cancel the event"
            onSave={() => onSave({ double_xp_action: "clear" })}
          />
        </>
      ) : (
        <>
          <p className="ds-lvl-note">
            {dxp?.state === "ended" ? "The last event has ended. " : ""}Start one now — it begins the moment
            you save.
          </p>
          <div className="ds-prot-fields">
            <label className="ds-field">
              Runs for (hours)
              <input
                type="number"
                min={0.25}
                max={168}
                step={0.25}
                value={hours}
                onChange={(event) => setHours(event.target.value)}
              />
            </label>
            <label className="ds-field">
              Multiplier
              <input
                type="number"
                min={0}
                max={5}
                step={0.5}
                value={multiplier}
                onChange={(event) => setMultiplier(event.target.value)}
              />
            </label>
          </div>
          <SectionFoot
            section="doublexp"
            saving={saving}
            status={status}
            saveLabel="Start the event"
            onSave={() =>
              onSave({
                double_xp_action: "start",
                double_xp_hours: Number(hours) || 1,
                double_xp_multiplier: Number(multiplier) || 2,
              })
            }
          />
        </>
      )}
    </section>
  );
}
