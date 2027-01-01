"use client";

import { useCallback, useEffect, useState } from "react";
import type { GuildChannelOption } from "@/lib/levelingLive";
import type { StarboardSettings, StarboardSnapshot } from "@/lib/starboardLive";

// Engagement → Starboard (revamp Slice 5). Reads and writes go
// through the bot (starboard_snapshot / starboard_update_settings
// commands): settings live in the bot's guild config, the post stats
// in its Postgres. Every save is verified by the bot's read-back
// before this page says "Saved".
//
// Bot rules that are NOT settings, stated on the card instead of
// faked as editors: a member's own star never counts toward the
// threshold, and the ignore list covers channels only.

type LoadState = "loading" | "ready" | "unavailable";
type SaveStatus = { kind: "saved" | "error"; text: string } | null;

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

export default function EngagementStarboard() {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<StarboardSnapshot | null>(null);
  const [channels, setChannels] = useState<GuildChannelOption[]>([]);
  const [draft, setDraft] = useState<{
    enabled: boolean;
    channelId: string;
    emoji: string;
    threshold: string;
    ignoredChannelIds: string[];
    deleteBelowThreshold: boolean;
  }>({ enabled: false, channelId: "", emoji: "⭐", threshold: "3", ignoredChannelIds: [], deleteBelowThreshold: false });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(null);

  const seed = useCallback((settings: StarboardSettings) => {
    setDraft({
      enabled: settings.enabled,
      channelId: settings.channelId || "",
      emoji: settings.emoji,
      threshold: String(settings.threshold),
      ignoredChannelIds: [...settings.ignoredChannelIds],
      deleteBelowThreshold: settings.deleteBelowThreshold,
    });
  }, []);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/starboard", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: StarboardSnapshot;
        channels?: GuildChannelOption[];
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The starboard snapshot could not be loaded.");
        setState("unavailable");
        return;
      }
      setSnapshot(json.snapshot);
      setChannels(json.channels || []);
      seed(json.snapshot.settings);
      setState("ready");
    } catch {
      setError("The starboard snapshot could not be loaded.");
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
      const res = await fetch("/api/dashboard/starboard", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patch: {
            enabled: draft.enabled,
            channel_id: draft.channelId || null,
            emoji: draft.emoji,
            threshold: Number(draft.threshold),
            ignored_channel_ids: draft.ignoredChannelIds,
            delete_below_threshold: draft.deleteBelowThreshold,
          },
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        settings?: StarboardSettings;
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
        <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s starboard…
      </p>
    );
  }

  if (state === "unavailable" || !snapshot) {
    return (
      <div className="ds-landing-error" role="alert">
        <p className="ds-landing-error-title">Starboard couldn&apos;t load</p>
        <p className="ds-landing-error-cause">{error}</p>
        <p className="ds-landing-error-cause">
          Nothing here is guessed — when the bot answers, this page shows its real settings and most-starred posts.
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
  const textChannels = channels.filter((channel) => channel.kind !== "voice");

  return (
    <div className="ds-eng-grid">
      <section className="ds-card" aria-label="Starboard settings">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Starboard</h3>
            <div className="ds-card-sub">
              {settings.enabled
                ? settings.channelId
                  ? "On — starred posts land on the board"
                  : "On, but no board channel is picked yet"
                : "Off — nothing is posted to a board"}
            </div>
          </div>
          <span className={`ds-tag ${settings.enabled ? "on" : ""}`}>{settings.enabled ? "On" : "Off"}</span>
        </div>
        <Toggle
          label="Starboard"
          hint="Posts that collect enough of the star emoji are pinned to the board channel."
          value={draft.enabled}
          onChange={(next) => setDraft((prev) => ({ ...prev, enabled: next }))}
        />
        <div className="ds-prot-fields">
          <label className="ds-field">
            Stars needed
            <input
              type="number"
              min={1}
              max={25}
              step={1}
              value={draft.threshold}
              onChange={(event) => setDraft((prev) => ({ ...prev, threshold: event.target.value }))}
            />
            <span className="ds-lvl-hint">Reactions (1–25) before a post is pinned to the board.</span>
          </label>
          <label className="ds-field">
            Star emoji
            <input
              type="text"
              maxLength={64}
              value={draft.emoji}
              onChange={(event) => setDraft((prev) => ({ ...prev, emoji: event.target.value }))}
            />
            <span className="ds-lvl-hint">A unicode emoji, or a custom emoji&apos;s name / name:id.</span>
          </label>
          <label className="ds-field">
            Board channel
            <select
              value={draft.channelId}
              onChange={(event) => setDraft((prev) => ({ ...prev, channelId: event.target.value }))}
            >
              <option value="">No channel picked</option>
              {textChannels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  #{channel.name}
                </option>
              ))}
              {draft.channelId && !textChannels.some((channel) => channel.id === draft.channelId) ? (
                <option value={draft.channelId}>channel {draft.channelId} (not in list)</option>
              ) : null}
            </select>
          </label>
        </div>
        <Toggle
          label="Delete posts that drop below the threshold"
          hint="Off (the standard behaviour): the post stays and its count updates. On: the board post is removed when stars fall back under the threshold."
          value={draft.deleteBelowThreshold}
          onChange={(next) => setDraft((prev) => ({ ...prev, deleteBelowThreshold: next }))}
        />
        <div className="ds-lvl-list-head">Ignored channels — never starred</div>
        <div className="ds-lvl-checks">
          {textChannels.length ? (
            textChannels.map((channel) => (
              <label key={channel.id} className="ds-lvl-check">
                <input
                  type="checkbox"
                  checked={draft.ignoredChannelIds.includes(channel.id)}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      ignoredChannelIds: event.target.checked
                        ? [...prev.ignoredChannelIds, channel.id]
                        : prev.ignoredChannelIds.filter((id) => id !== channel.id),
                    }))
                  }
                />
                <span>#{channel.name}</span>
              </label>
            ))
          ) : (
            <p className="ds-lvl-note">
              Channel list unavailable — saved ignores still apply: {draft.ignoredChannelIds.length} set.
            </p>
          )}
        </div>
        <p className="ds-lvl-note">
          A member&apos;s own star never counts toward the threshold — that&apos;s a bot rule, not a setting, so
          there&apos;s no switch for it here. The ignore list covers channels only, for the same reason.
        </p>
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

      <section className="ds-card" aria-label="Top starred posts">
        <div className="ds-card-head">
          <div>
            <h3 className="ds-card-title">Top starred</h3>
            <div className="ds-card-sub">Most-starred posts of all time — the bot keeps no weekly window</div>
          </div>
        </div>
        {!snapshot.statsAvailable ? (
          <p className="ds-empty-note">
            <strong>Star stats aren&apos;t reachable right now.</strong> The settings above are the bot&apos;s real
            ones; the post counts live in a store the bot couldn&apos;t read this time.
          </p>
        ) : snapshot.topPosts.length === 0 ? (
          <p className="ds-empty-note">
            <strong>No starred posts yet.</strong> When a post collects {settings.threshold}{" "}
            {settings.emoji} reactions it lands on the board and shows up here.
          </p>
        ) : (
          <>
            <div className="ds-lvl-board">
              {snapshot.topPosts.map((post) => (
                <div key={post.originalMessageId} className="ds-lvl-leader-row">
                  <span className="ds-gold ds-lvl-rank">
                    {settings.emoji} {post.starCount}
                  </span>
                  <span className="ds-lvl-leader-main">
                    <span className="ds-lvl-leader-name">{post.authorName || `member ${post.authorId || "unknown"}`}</span>
                    <span className="ds-lvl-leader-sub">
                      {post.channelName ? `#${post.channelName}` : "unknown channel"}
                      {post.jumpUrl ? (
                        <>
                          {" · "}
                          <a href={post.jumpUrl} target="_blank" rel="noreferrer">
                            Jump to message
                          </a>
                        </>
                      ) : null}
                      {post.boardUrl ? (
                        <>
                          {" · "}
                          <a href={post.boardUrl} target="_blank" rel="noreferrer">
                            View on the board
                          </a>
                        </>
                      ) : null}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            {snapshot.topMembers.length ? (
              <>
                <div className="ds-lvl-list-head">Most-starred members</div>
                <div className="ds-lvl-board">
                  {snapshot.topMembers.map((member) => (
                    <div key={member.authorId} className="ds-lvl-leader-row">
                      <span className="ds-lvl-leader-main">
                        <span className="ds-lvl-leader-name">{member.name || `member ${member.authorId}`}</span>
                        <span className="ds-lvl-leader-sub">
                          {member.posts} post{member.posts === 1 ? "" : "s"} on the board
                        </span>
                      </span>
                      <span className="ds-lvl-leader-meta">
                        {settings.emoji} {member.stars}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
