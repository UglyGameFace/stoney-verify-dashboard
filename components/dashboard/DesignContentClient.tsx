"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CARD_COLOR_MODES,
  CARD_FONT_STYLES,
  CARD_SHUFFLE_MODES,
  CARD_THEMES,
  type ContentChannelOption,
  type ContentRoleOption,
  type ContentSnapshot,
  type CustomCommandRow,
  type AutoResponderRow,
  type ReactionRoleBinding,
} from "@/lib/contentLive";

// Design & Content (revamp Slice 9) — replaces the PlannedPage.
//
// Desktop (mockup D.content): full editing forms in a 2-column card
// grid — Welcome flow, Reaction roles, Custom commands, Voice &
// transcripts — plus the real systems the mockup didn't draw:
// welcome/goodbye card style, the Embed Studio library summary, and
// Soundboard clips. Phone (mockup M.content): NOT the desktop forms
// shrunk — a stacked index of summary cards; tapping Edit opens that
// one tool. The CSS enforces the split (bodies always open on
// desktop, one open at a time on phone).
//
// Every save goes to /api/dashboard/content (or .../soundboard) and
// is only shown as "Saved" after the server's read-back verification
// returns ok — a mismatch adopts the values the bot/Discord actually
// has and says which fields didn't stick.

type LoadState = "loading" | "ready" | "unavailable";
type SectionStatus = { kind: "saved" | "error"; text: string } | null;

type Sound = {
  id: string;
  name: string;
  emojiId: string;
  emojiName: string;
  volume: number;
  available: boolean;
  custom: boolean;
  audioUrl: string;
};

type SoundSlots = { used: number; cap: number; premiumTier: number };

type ContentResponse = {
  ok: boolean;
  error?: string;
  snapshot?: ContentSnapshot;
  channels?: ContentChannelOption[];
  roles?: ContentRoleOption[];
};

function channelLabel(channels: ContentChannelOption[], id: string): string {
  const found = channels.find((c) => c.id === id);
  return found ? `#${found.name}` : id ? `channel ${id}` : "Not set";
}

function roleLabel(roles: ContentRoleOption[], id: string): string {
  const found = roles.find((r) => r.id === id);
  return found ? found.name : id ? `role ${id}` : "None";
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

function Section({
  id,
  title,
  sub,
  summary,
  openKey,
  setOpenKey,
  children,
}: {
  id: string;
  title: string;
  sub: string;
  summary: string;
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
  children: ReactNode;
}) {
  const open = openKey === id;
  return (
    <section className={`ds-card ds-dc-card ${open ? "open" : ""}`}>
      <div className="ds-card-head">
        <div>
          <h2 className="ds-card-title">{title}</h2>
          <div className="ds-card-sub">{sub}</div>
          <div className="ds-dc-summary">{summary}</div>
        </div>
        <button
          type="button"
          className="ds-btn small ds-dc-edit-btn"
          aria-expanded={open}
          onClick={() => setOpenKey(open ? null : id)}
        >
          {open ? "Close" : "Edit"}
        </button>
      </div>
      <div className="ds-dc-body">{children}</div>
    </section>
  );
}

function SectionFoot({
  saving,
  status,
  onSave,
  saveLabel = "Save",
}: {
  saving: boolean;
  status: SectionStatus;
  onSave: () => void;
  saveLabel?: string;
}) {
  return (
    <div className="ds-lvl-foot">
      <button type="button" className="ds-btn primary" onClick={onSave} disabled={saving}>
        {saving ? "Saving…" : saveLabel}
      </button>
      {status ? (
        <span className={`ds-lvl-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
          {status.text}
        </span>
      ) : null}
    </div>
  );
}

export default function DesignContentClient({ guildId }: { guildId: string }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState("");
  const [snapshot, setSnapshot] = useState<ContentSnapshot | null>(null);
  const [channels, setChannels] = useState<ContentChannelOption[]>([]);
  const [roles, setRoles] = useState<ContentRoleOption[]>([]);
  const [openKey, setOpenKey] = useState<string | null>("welcome");
  const [saving, setSaving] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, SectionStatus>>({});

  // Drafts
  const [welcomeChannel, setWelcomeChannel] = useState("");
  const [welcomeTitle, setWelcomeTitle] = useState("");
  const [welcomeBody, setWelcomeBody] = useState("");
  const [joinEnabled, setJoinEnabled] = useState(false);
  const [joinChannel, setJoinChannel] = useState("");
  const [joinTitle, setJoinTitle] = useState("");
  const [joinBody, setJoinBody] = useState("");
  const [leaveEnabled, setLeaveEnabled] = useState(false);
  const [leaveTitle, setLeaveTitle] = useState("");
  const [leaveBody, setLeaveBody] = useState("");
  const [commands, setCommands] = useState<CustomCommandRow[]>([]);
  const [responders, setResponders] = useState<AutoResponderRow[]>([]);
  const [bindings, setBindings] = useState<ReactionRoleBinding[]>([]);
  const [hubChannel, setHubChannel] = useState("");
  const [transcriptsEnabled, setTranscriptsEnabled] = useState(false);
  const [transcriptsChannel, setTranscriptsChannel] = useState("");
  const [cardDraft, setCardDraft] = useState<Record<string, unknown>>({});

  const applySnapshot = useCallback((snap: ContentSnapshot) => {
    setSnapshot(snap);
    setWelcomeChannel(snap.welcome.channelId);
    setWelcomeTitle(snap.welcome.messageTitle);
    setWelcomeBody(snap.welcome.messageBody);
    setJoinEnabled(snap.welcome.joinGreeting.enabled);
    setJoinChannel(snap.welcome.joinGreeting.channelIsOwn ? snap.welcome.joinGreeting.channelId : "");
    setJoinTitle(snap.welcome.joinGreeting.title);
    setJoinBody(snap.welcome.joinGreeting.body);
    setLeaveEnabled(snap.welcome.leaveGreeting.enabled);
    setLeaveTitle(snap.welcome.leaveGreeting.title);
    setLeaveBody(snap.welcome.leaveGreeting.body);
    setCommands(snap.customCommands.commands.map((c) => ({ ...c })));
    setResponders(snap.customCommands.responders.map((r) => ({ ...r })));
    setBindings(snap.reactionRoles.map((b) => ({ ...b })));
    setHubChannel(snap.tempVoice.hubChannelId);
    setTranscriptsEnabled(snap.transcripts.enabled);
    setTranscriptsChannel(snap.transcripts.channelId);
    setCardDraft({
      welcome_enabled: snap.welcome.cardEnabled,
      exit_enabled: snap.exitCard.enabled,
      welcome_theme: snap.welcome.card.theme,
      welcome_font_style: snap.welcome.card.fontStyle,
      welcome_color_mode: snap.welcome.card.colorMode,
      welcome_shuffle_mode: snap.welcome.card.shuffleMode,
      welcome_custom_primary: snap.welcome.card.customPrimary,
      welcome_custom_secondary: snap.welcome.card.customSecondary,
      exit_theme: snap.exitCard.card.theme,
      exit_font_style: snap.exitCard.card.fontStyle,
      exit_color_mode: snap.exitCard.card.colorMode,
      exit_shuffle_mode: snap.exitCard.card.shuffleMode,
      exit_custom_primary: snap.exitCard.card.customPrimary,
      exit_custom_secondary: snap.exitCard.card.customSecondary,
    });
  }, []);

  const load = useCallback(async () => {
    setLoadState("loading");
    setLoadError("");
    try {
      const res = await fetch("/api/dashboard/content", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as ContentResponse | null;
      if (!res.ok || !data?.ok || !data.snapshot) {
        throw new Error(data?.error || "The content settings could not be loaded.");
      }
      setChannels(data.channels || []);
      setRoles(data.roles || []);
      applySnapshot(data.snapshot);
      setLoadState("ready");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "The content settings could not be loaded.");
      setLoadState("unavailable");
    }
  }, [applySnapshot]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSection = useCallback(
    async (section: string, payload: Record<string, unknown>) => {
      setSaving(section);
      setStatus((prev) => ({ ...prev, [section]: null }));
      try {
        const res = await fetch("/api/dashboard/content", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ section, ...payload }),
        });
        const data = (await res.json().catch(() => null)) as ContentResponse | null;
        if (data?.snapshot) applySnapshot(data.snapshot);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || "The save failed.");
        }
        setStatus((prev) => ({ ...prev, [section]: { kind: "saved", text: "Saved — verified against the bot's settings." } }));
      } catch (error) {
        setStatus((prev) => ({
          ...prev,
          [section]: { kind: "error", text: error instanceof Error ? error.message : "The save failed." },
        }));
      } finally {
        setSaving(null);
      }
    },
    [applySnapshot]
  );

  const textChannels = useMemo(() => channels.filter((c) => c.kind === "text" || c.kind === "announcement"), [channels]);
  const voiceChannels = useMemo(() => channels.filter((c) => c.kind === "voice"), [channels]);

  if (loadState === "loading") {
    return (
      <div className="ds-dc-wrap">
        <header className="ds-dc-head">
          <h1>Design &amp; Content</h1>
          <p>Loading this server&apos;s content settings…</p>
        </header>
      </div>
    );
  }

  if (loadState === "unavailable" || !snapshot) {
    return (
      <div className="ds-dc-wrap">
        <header className="ds-dc-head">
          <h1>Design &amp; Content</h1>
          <p>The server&apos;s voice and furniture — welcome flow, reaction roles, custom commands, temp voice, and transcripts.</p>
        </header>
        <div className="ds-card">
          <h2 className="ds-card-title">Couldn&apos;t load content settings</h2>
          <p className="ds-card-sub">{loadError || "Something went wrong reading this server's settings."}</p>
          <button type="button" className="ds-btn primary" onClick={() => void load()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const rrGroups = new Map<string, ReactionRoleBinding[]>();
  for (const b of bindings) {
    const list = rrGroups.get(b.messageId) || [];
    list.push(b);
    rrGroups.set(b.messageId, list);
  }

  return (
    <div className="ds-dc-wrap">
      <header className="ds-dc-head">
        <h1>Design &amp; Content</h1>
        <p>The server&apos;s voice and furniture — welcome flow, reaction roles, custom commands, temp voice, and transcripts.</p>
      </header>

      <div className="ds-dc-grid">
        <Section
          id="welcome"
          title="Welcome flow"
          sub="The start-here message the bot posts and keeps updated in the welcome channel."
          summary={`Channel, message · ${channelLabel(textChannels, snapshot.welcome.channelId)}`}
          openKey={openKey}
          setOpenKey={setOpenKey}
        >
          <label className="ds-field">
            Welcome channel
            <select value={welcomeChannel} onChange={(e) => setWelcomeChannel(e.target.value)}>
              <option value="">Not set — bot finds a welcome channel by name</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
              {welcomeChannel && !textChannels.some((c) => c.id === welcomeChannel) ? (
                <option value={welcomeChannel}>channel {welcomeChannel}</option>
              ) : null}
            </select>
          </label>
          <label className="ds-field">
            Title
            <input value={welcomeTitle} maxLength={256} onChange={(e) => setWelcomeTitle(e.target.value)} />
          </label>
          <label className="ds-field">
            Message
            <textarea value={welcomeBody} rows={7} maxLength={4000} onChange={(e) => setWelcomeBody(e.target.value)} />
          </label>
          <p className="ds-dc-note">
            Variables the bot fills in: {"{server_name}"}, {"{rules}"}, {"{verify}"}, {"{support}"}.
            {snapshot.welcome.usesDefaultTitle && snapshot.welcome.usesDefaultBody
              ? " This server is still on the bot's default wording — saving makes it its own."
              : ""}
          </p>
          <SectionFoot
            saving={saving === "welcome"}
            status={status.welcome}
            saveLabel="Save welcome flow"
            onSave={() =>
              void saveSection("welcome", { channel_id: welcomeChannel, title: welcomeTitle, body: welcomeBody })
            }
          />

          <h3 className="ds-dc-h3">Join &amp; leave greetings</h3>
          <p className="ds-dc-note">
            A short announcement each time a member joins or leaves — separate from the start-here post above.
            Variables: {"{username}"}, {"{member_count}"}, {"{rules_channel}"}, {"{verify_channel}"},{" "}
            {"{support_channel}"}, {"{random_welcome_line}"} (join only).
          </p>
          <Toggle
            label="Join greeting"
            hint="Posted when a member joins."
            value={joinEnabled}
            onChange={setJoinEnabled}
          />
          <label className="ds-field">
            Join greeting channel
            <select value={joinChannel} onChange={(e) => setJoinChannel(e.target.value)}>
              <option value="">Same as the welcome channel</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
              {joinChannel && !textChannels.some((c) => c.id === joinChannel) ? (
                <option value={joinChannel}>channel {joinChannel}</option>
              ) : null}
            </select>
          </label>
          <label className="ds-field">
            Join title
            <input value={joinTitle} maxLength={256} onChange={(e) => setJoinTitle(e.target.value)} />
          </label>
          <label className="ds-field">
            Join message
            <textarea value={joinBody} rows={3} maxLength={2000} onChange={(e) => setJoinBody(e.target.value)} />
          </label>
          <Toggle
            label="Leave greeting"
            hint="Posted when a member leaves. The goodbye card style is under Welcome & goodbye cards."
            value={leaveEnabled}
            onChange={setLeaveEnabled}
          />
          <label className="ds-field">
            Leave title
            <input value={leaveTitle} maxLength={256} onChange={(e) => setLeaveTitle(e.target.value)} />
          </label>
          <label className="ds-field">
            Leave message
            <textarea value={leaveBody} rows={2} maxLength={2000} onChange={(e) => setLeaveBody(e.target.value)} />
          </label>
          <SectionFoot
            saving={saving === "greetings"}
            status={status.greetings}
            saveLabel="Save greetings"
            onSave={() =>
              void saveSection("greetings", {
                join_enabled: joinEnabled,
                join_channel_id: joinChannel,
                join_title: joinTitle,
                join_body: joinBody,
                leave_enabled: leaveEnabled,
                leave_title: leaveTitle,
                leave_body: leaveBody,
              })
            }
          />
        </Section>

        <Section
          id="reaction-roles"
          title="Reaction roles"
          sub="React on a message, get the role. One emoji grants one role per message."
          summary={`${bindings.length} binding${bindings.length === 1 ? "" : "s"} · ${rrGroups.size} message${rrGroups.size === 1 ? "" : "s"}`}
          openKey={openKey}
          setOpenKey={setOpenKey}
        >
          {bindings.length === 0 ? (
            <p className="ds-empty-note">No reaction roles yet. Add the first binding below.</p>
          ) : (
            <div className="ds-dc-list">
              {bindings.map((b, idx) => (
                <div className="ds-dc-row" key={`${b.messageId}-${b.emoji}-${idx}`}>
                  <div className="ds-dc-row-main">
                    <span className="ds-dc-emoji">{b.emoji}</span>
                    <span>
                      → <strong>{roleLabel(roles, b.roleId)}</strong>
                      <span className="ds-dc-row-sub">
                        {" "}
                        on message {b.messageId}
                        {b.channelId ? ` in ${channelLabel(textChannels, b.channelId)}` : ""}
                        {b.unique ? " · one choice per message" : ""}
                        {b.lockRoleId ? ` · needs ${roleLabel(roles, b.lockRoleId)} first` : ""}
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="ds-btn small danger"
                    onClick={() => setBindings(bindings.filter((_, i) => i !== idx))}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
          <BindingAdder
            roles={roles}
            onAdd={(b) => setBindings([...bindings, b])}
          />
          <SectionFoot
            saving={saving === "reaction_roles"}
            status={status.reaction_roles}
            saveLabel="Save reaction roles"
            onSave={() =>
              void saveSection("reaction_roles", {
                bindings: bindings.map((b) => ({
                  message_id: b.messageId,
                  channel_id: b.channelId,
                  emoji: b.emoji,
                  role_id: b.roleId,
                  unique: b.unique,
                  lock_role_id: b.lockRoleId,
                })),
              })
            }
          />
        </Section>

        <Section
          id="custom-commands"
          title="Custom commands"
          sub="Fixed replies members trigger with !name — plus autoresponders that answer a keyword. Variables: {user}, {server}, {count}."
          summary={`!${commands.map((c) => c.name).join(" · !") || "none yet"} · ${commands.length} live · ${responders.length} autoresponder${responders.length === 1 ? "" : "s"}`}
          openKey={openKey}
          setOpenKey={setOpenKey}
        >
          <h3 className="ds-dc-h3">Commands</h3>
          {commands.length === 0 ? <p className="ds-empty-note">No custom commands yet.</p> : null}
          <div className="ds-dc-list">
            {commands.map((c, idx) => (
              <div className="ds-dc-edit-block" key={`cmd-${idx}`}>
                <div className="ds-dc-inline">
                  <label className="ds-field ds-dc-grow">
                    Name
                    <input
                      value={c.name}
                      maxLength={32}
                      onChange={(e) => {
                        const next = [...commands];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setCommands(next);
                      }}
                    />
                  </label>
                  <label className="ds-field ds-dc-cooldown">
                    Cooldown (s)
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={c.cooldownSeconds}
                      onChange={(e) => {
                        const next = [...commands];
                        next[idx] = { ...next[idx], cooldownSeconds: Number(e.target.value) };
                        setCommands(next);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="ds-btn small danger"
                    onClick={() => setCommands(commands.filter((_, i) => i !== idx))}
                  >
                    Delete
                  </button>
                </div>
                <label className="ds-field">
                  Reply — used {c.count} time{c.count === 1 ? "" : "s"}
                  <textarea
                    value={c.text}
                    rows={2}
                    maxLength={1000}
                    onChange={(e) => {
                      const next = [...commands];
                      next[idx] = { ...next[idx], text: e.target.value };
                      setCommands(next);
                    }}
                  />
                </label>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="ds-btn"
            disabled={commands.length >= 25}
            onClick={() => setCommands([...commands, { name: "", text: "", cooldownSeconds: 10, count: 0 }])}
          >
            Add a command
          </button>

          <h3 className="ds-dc-h3">Autoresponders</h3>
          {responders.length === 0 ? <p className="ds-empty-note">No autoresponders yet.</p> : null}
          <div className="ds-dc-list">
            {responders.map((r, idx) => (
              <div className="ds-dc-edit-block" key={`resp-${idx}`}>
                <div className="ds-dc-inline">
                  <label className="ds-field ds-dc-grow">
                    Keyword / phrase
                    <input
                      value={r.keyword}
                      maxLength={100}
                      onChange={(e) => {
                        const next = [...responders];
                        next[idx] = { ...next[idx], keyword: e.target.value };
                        setResponders(next);
                      }}
                    />
                  </label>
                  <label className="ds-field ds-dc-cooldown">
                    Cooldown (s)
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={r.cooldownSeconds}
                      onChange={(e) => {
                        const next = [...responders];
                        next[idx] = { ...next[idx], cooldownSeconds: Number(e.target.value) };
                        setResponders(next);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="ds-btn small danger"
                    onClick={() => setResponders(responders.filter((_, i) => i !== idx))}
                  >
                    Delete
                  </button>
                </div>
                <label className="ds-field">
                  Reply — used {r.count} time{r.count === 1 ? "" : "s"}
                  <textarea
                    value={r.text}
                    rows={2}
                    maxLength={1000}
                    onChange={(e) => {
                      const next = [...responders];
                      next[idx] = { ...next[idx], text: e.target.value };
                      setResponders(next);
                    }}
                  />
                </label>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="ds-btn"
            disabled={responders.length >= 25}
            onClick={() => setResponders([...responders, { keyword: "", text: "", cooldownSeconds: 60, count: 0 }])}
          >
            Add an autoresponder
          </button>
          <SectionFoot
            saving={saving === "custom_commands"}
            status={status.custom_commands}
            saveLabel="Save commands"
            onSave={() =>
              void saveSection("custom_commands", {
                commands: commands.map((c) => ({ name: c.name, text: c.text, cooldown_seconds: c.cooldownSeconds })),
                responders: responders.map((r) => ({ keyword: r.keyword, text: r.text, cooldown_seconds: r.cooldownSeconds })),
              })
            }
          />
        </Section>

        <Section
          id="voice"
          title="Voice & transcripts"
          sub="Join-to-create temp voice, and ticket transcripts saved when a ticket closes."
          summary={`Join-to-create ${snapshot.tempVoice.hubChannelId ? `· ${channelLabel(voiceChannels, snapshot.tempVoice.hubChannelId)}` : "· Off"} · Transcripts ${snapshot.transcripts.enabled ? "· On" : "· Off"}`}
          openKey={openKey}
          setOpenKey={setOpenKey}
        >
          <label className="ds-field">
            Join-to-create hub (voice channel)
            <select value={hubChannel} onChange={(e) => setHubChannel(e.target.value)}>
              <option value="">Off — no temp voice channels</option>
              {voiceChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              {hubChannel && !voiceChannels.some((c) => c.id === hubChannel) ? (
                <option value={hubChannel}>channel {hubChannel}</option>
              ) : null}
            </select>
          </label>
          {snapshot.tempVoice.channels.length ? (
            <div className="ds-dc-list">
              <p className="ds-dc-note">Live temp channels right now (managed by their owners in Discord):</p>
              {snapshot.tempVoice.channels.map((c) => (
                <div className="ds-dc-row" key={c.channelId}>
                  <span>
                    {c.name || "Temp channel"}
                    <span className="ds-dc-row-sub">
                      {" "}
                      · {c.userLimit ? `limit ${c.userLimit}` : "no limit"}
                      {c.locked ? " · locked" : ""}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <SectionFoot
            saving={saving === "temp_voice"}
            status={status.temp_voice}
            saveLabel="Save temp voice"
            onSave={() => void saveSection("temp_voice", { hub_channel_id: hubChannel })}
          />

          <Toggle
            label="Ticket transcripts"
            hint="Saved and attached when a ticket closes."
            value={transcriptsEnabled}
            onChange={setTranscriptsEnabled}
          />
          <label className="ds-field">
            Transcript log channel
            <select value={transcriptsChannel} onChange={(e) => setTranscriptsChannel(e.target.value)}>
              <option value="">Not set — files are kept on the bot only</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
              {transcriptsChannel && !textChannels.some((c) => c.id === transcriptsChannel) ? (
                <option value={transcriptsChannel}>channel {transcriptsChannel}</option>
              ) : null}
            </select>
          </label>
          <SectionFoot
            saving={saving === "transcripts"}
            status={status.transcripts}
            saveLabel="Save transcripts"
            onSave={() =>
              void saveSection("transcripts", { enabled: transcriptsEnabled, channel_id: transcriptsChannel })
            }
          />
          <p className="ds-dc-note">
            Voice XP tracking lives with the leveling settings (Engagement → Leveling) — it feeds leveling and
            analytics from there.
          </p>
        </Section>

        <Section
          id="cards"
          title="Welcome & goodbye cards"
          sub="The image cards posted when members join and leave. Background and font uploads stay in the Discord studio — they're files, not settings."
          summary={`Welcome cards ${snapshot.welcome.cardEnabled ? "· On" : "· Off"} · Goodbye cards ${snapshot.exitCard.enabled ? "· On" : "· Off"}`}
          openKey={openKey}
          setOpenKey={setOpenKey}
        >
          <Toggle
            label="Welcome cards"
            hint={
              snapshot.welcome.cardHasCustomBackground || snapshot.welcome.cardHasCustomFont
                ? `Custom ${snapshot.welcome.cardHasCustomBackground ? "background" : ""}${snapshot.welcome.cardHasCustomBackground && snapshot.welcome.cardHasCustomFont ? " and " : ""}${snapshot.welcome.cardHasCustomFont ? "font" : ""} uploaded in Discord — kept as-is.`
                : "A picture card with the member's name when someone joins."
            }
            value={cardDraft.welcome_enabled === true}
            onChange={(v) => setCardDraft({ ...cardDraft, welcome_enabled: v })}
          />
          <div className="ds-dc-form-grid">
            <StyleSelect label="Welcome theme" draft={cardDraft} setDraft={setCardDraft} field="welcome_theme" options={CARD_THEMES} />
            <StyleSelect label="Welcome font" draft={cardDraft} setDraft={setCardDraft} field="welcome_font_style" options={CARD_FONT_STYLES} />
            <StyleSelect label="Welcome colors" draft={cardDraft} setDraft={setCardDraft} field="welcome_color_mode" options={CARD_COLOR_MODES} />
            <StyleSelect label="Welcome shuffle" draft={cardDraft} setDraft={setCardDraft} field="welcome_shuffle_mode" options={CARD_SHUFFLE_MODES} />
            <label className="ds-field">
              Custom color 1 (for Custom Colors)
              <input
                value={String(cardDraft.welcome_custom_primary ?? "")}
                placeholder="#22DCFF"
                maxLength={7}
                onChange={(e) => setCardDraft({ ...cardDraft, welcome_custom_primary: e.target.value })}
              />
            </label>
            <label className="ds-field">
              Custom color 2
              <input
                value={String(cardDraft.welcome_custom_secondary ?? "")}
                placeholder="#9BE33D"
                maxLength={7}
                onChange={(e) => setCardDraft({ ...cardDraft, welcome_custom_secondary: e.target.value })}
              />
            </label>
          </div>

          <Toggle
            label="Goodbye cards"
            hint={
              snapshot.exitCard.enabledIsExplicit
                ? "Posted when a member leaves."
                : "Currently on/off by the server's older settings — saving here makes it explicit."
            }
            value={cardDraft.exit_enabled === true}
            onChange={(v) => setCardDraft({ ...cardDraft, exit_enabled: v })}
          />
          <div className="ds-dc-form-grid">
            <StyleSelect label={`Goodbye theme${snapshot.exitCard.inherits.theme ? " (inherits welcome)" : ""}`} draft={cardDraft} setDraft={setCardDraft} field="exit_theme" options={CARD_THEMES} />
            <StyleSelect label={`Goodbye font${snapshot.exitCard.inherits.fontStyle ? " (inherits welcome)" : ""}`} draft={cardDraft} setDraft={setCardDraft} field="exit_font_style" options={CARD_FONT_STYLES} />
            <StyleSelect label={`Goodbye colors${snapshot.exitCard.inherits.colorMode ? " (inherits welcome)" : ""}`} draft={cardDraft} setDraft={setCardDraft} field="exit_color_mode" options={CARD_COLOR_MODES} />
            <StyleSelect label={`Goodbye shuffle${snapshot.exitCard.inherits.shuffleMode ? " (inherits welcome)" : ""}`} draft={cardDraft} setDraft={setCardDraft} field="exit_shuffle_mode" options={CARD_SHUFFLE_MODES} />
            <label className="ds-field">
              Goodbye custom color 1
              <input
                value={String(cardDraft.exit_custom_primary ?? "")}
                placeholder="#22DCFF"
                maxLength={7}
                onChange={(e) => setCardDraft({ ...cardDraft, exit_custom_primary: e.target.value })}
              />
            </label>
            <label className="ds-field">
              Goodbye custom color 2
              <input
                value={String(cardDraft.exit_custom_secondary ?? "")}
                placeholder="#9BE33D"
                maxLength={7}
                onChange={(e) => setCardDraft({ ...cardDraft, exit_custom_secondary: e.target.value })}
              />
            </label>
          </div>
          <SectionFoot
            saving={saving === "cards"}
            status={status.cards}
            saveLabel="Save card style"
            onSave={() => void saveSection("cards", cardDraft)}
          />
        </Section>

        <Section
          id="embeds"
          title="Embed Studio library"
          sub="What's saved in this server's Embed Studio. The full editor — build, edit, save drafts and templates, publish to a channel — lives on its own page."
          summary={`${snapshot.embedLibrary.total} saved item${snapshot.embedLibrary.total === 1 ? "" : "s"}`}
          openKey={openKey}
          setOpenKey={setOpenKey}
        >
          <p className="ds-dc-note">
            <a className="ds-btn small primary" href={`/dashboard/${guildId}/embeds`}>
              Open the Embed Studio editor
            </a>
          </p>
          {snapshot.embedLibrary.total === 0 ? (
            <p className="ds-empty-note">
              Nothing saved yet. Open the editor above to build the first one, or /dank in Discord → Embed Studio.
            </p>
          ) : (
            <div className="ds-dc-list">
              {snapshot.embedLibrary.sections.map((section) => (
                <div className="ds-dc-row" key={section.key}>
                  <span>
                    <strong>{section.label}</strong>
                    <span className="ds-dc-row-sub">
                      {" "}
                      · {section.count}
                      {section.names.length ? ` — ${section.names.join(", ")}` : ""}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Section>

        <SoundboardSection guildId={guildId} openKey={openKey} setOpenKey={setOpenKey} />
      </div>
    </div>
  );
}

function StyleSelect({
  label,
  draft,
  setDraft,
  field,
  options,
}: {
  label: string;
  draft: Record<string, unknown>;
  setDraft: (next: Record<string, unknown>) => void;
  field: string;
  options: readonly { key: string; label: string }[];
}) {
  return (
    <label className="ds-field">
      {label}
      <select value={String(draft[field] ?? "")} onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}>
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function BindingAdder({
  roles,
  onAdd,
}: {
  roles: ContentRoleOption[];
  onAdd: (binding: ReactionRoleBinding) => void;
}) {
  const [messageRef, setMessageRef] = useState("");
  const [emoji, setEmoji] = useState("");
  const [roleId, setRoleId] = useState("");
  const [unique, setUnique] = useState(false);
  const [lockRoleId, setLockRoleId] = useState("");
  const [note, setNote] = useState("");

  return (
    <div className="ds-dc-adder">
      <h3 className="ds-dc-h3">Add a binding</h3>
      <label className="ds-field">
        Message link or ID (right-click a message → Copy Message Link)
        <input value={messageRef} placeholder="https://discord.com/channels/…" onChange={(e) => setMessageRef(e.target.value)} />
      </label>
      <div className="ds-dc-inline">
        <label className="ds-field ds-dc-emoji-field">
          Emoji
          <input value={emoji} maxLength={64} placeholder="🎬" onChange={(e) => setEmoji(e.target.value)} />
        </label>
        <label className="ds-field ds-dc-grow">
          Role it grants
          <select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">Pick a role…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ds-dc-inline">
        <label className="ds-field ds-dc-grow">
          Must already hold (optional lock role)
          <select value={lockRoleId} onChange={(e) => setLockRoleId(e.target.value)}>
            <option value="">No lock</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Toggle label="One choice per message" hint="Reacting to another emoji on the same message swaps the role instead of stacking." value={unique} onChange={setUnique} />
      {note ? (
        <p className="ds-dc-note" role="alert">
          {note}
        </p>
      ) : null}
      <button
        type="button"
        className="ds-btn"
        onClick={() => {
          const match = messageRef.match(/discord(?:app)?\.com\/channels\/\d{1,25}\/(\d{1,25})\/(\d{5,25})/);
          const bare = messageRef.trim().match(/^(\d{15,25})$/);
          const messageId = match ? match[2] : bare ? bare[1] : "";
          const channelId = match ? match[1] : "";
          if (!messageId) return setNote("Paste the message's link or its ID first.");
          if (!emoji.trim()) return setNote("Add the emoji members will react with.");
          if (!roleId) return setNote("Pick the role this emoji grants.");
          onAdd({ messageId, channelId, emoji: emoji.trim(), roleId, unique, lockRoleId });
          setMessageRef("");
          setEmoji("");
          setRoleId("");
          setUnique(false);
          setLockRoleId("");
          setNote("");
        }}
      >
        Add binding
      </button>
    </div>
  );
}

function SoundboardSection({
  guildId,
  openKey,
  setOpenKey,
}: {
  guildId: string;
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
}) {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [slots, setSlots] = useState<SoundSlots | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { name: string; volume: number; emojiName: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<SectionStatus>(null);
  const [confirmDelete, setConfirmDelete] = useState<Sound | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingRef = useRef<string | null>(null);
  const [uploadName, setUploadName] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const setPlaying = useCallback((id: string | null) => {
    playingRef.current = id;
    setPlayingId(id);
  }, []);

  const togglePlay = useCallback(
    (sound: Sound) => {
      if (!audioRef.current) audioRef.current = new Audio();
      const el = audioRef.current;
      if (playingRef.current === sound.id) {
        el.pause();
        setPlaying(null);
        return;
      }
      el.src = sound.audioUrl;
      el.onended = () => setPlaying(null);
      void el
        .play()
        .then(() => setPlaying(sound.id))
        .catch(() => setStatus({ kind: "error", text: `“${sound.name}” could not be played.` }));
    },
    [setPlaying]
  );

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/soundboard", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !Array.isArray(data.sounds)) {
        throw new Error(data?.error || "The sound list could not be loaded.");
      }
      setSounds(data.sounds);
      setSlots((data.slots as SoundSlots | null) ?? null);
      setDrafts(
        Object.fromEntries(
          (data.sounds as Sound[]).map((s) => [s.id, { name: s.name, volume: s.volume, emojiName: s.emojiName }])
        )
      );
      setState("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The sound list could not be loaded.");
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const adopt = useCallback((next: Sound[], nextSlots?: SoundSlots | null) => {
    setSounds(next);
    if (nextSlots !== undefined) setSlots(nextSlots);
    setDrafts(
      Object.fromEntries(next.map((s) => [s.id, { name: s.name, volume: s.volume, emojiName: s.emojiName }]))
    );
  }, []);

  const saveSound = async (sound: Sound) => {
    const draft = drafts[sound.id];
    if (!draft) return;
    setBusy(sound.id);
    setStatus(null);
    try {
      const res = await fetch("/api/dashboard/soundboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          sound_id: sound.id,
          name: draft.name,
          volume: draft.volume,
          emoji_name: sound.emojiId ? "" : draft.emojiName,
          emoji_id: sound.emojiId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.sounds)) adopt(data.sounds, (data?.slots as SoundSlots | null) ?? null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "The edit failed.");
      setStatus({ kind: "saved", text: `Saved "${sound.name}" — verified against Discord.` });
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "The edit failed." });
    } finally {
      setBusy(null);
    }
  };

  const deleteSound = async (sound: Sound) => {
    setBusy(sound.id);
    setStatus(null);
    try {
      const res = await fetch("/api/dashboard/soundboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", sound_id: sound.id }),
      });
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.sounds)) adopt(data.sounds, (data?.slots as SoundSlots | null) ?? null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "The delete failed.");
      setStatus({ kind: "saved", text: `Deleted "${sound.name}" — verified against Discord.` });
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "The delete failed." });
    } finally {
      setBusy(null);
      setConfirmDelete(null);
    }
  };

  const uploadSound = async () => {
    const file = uploadFile;
    const name = uploadName.trim();
    if (!file) {
      setStatus({ kind: "error", text: "Pick a clip file first (MP3 or Ogg)." });
      return;
    }
    if (name.length < 2) {
      setStatus({ kind: "error", text: "Give the clip a name (2–32 characters)." });
      return;
    }
    if (file.size > 512 * 1024) {
      setStatus({
        kind: "error",
        text: `That file is ${(file.size / 1024).toFixed(0)} KB — Discord's soundboard limit is 512 KB.`,
      });
      return;
    }
    setBusy("upload");
    setStatus(null);
    try {
      // Duration check from the file itself; Discord enforces the
      // same 5.2s cap server-side if the metadata can't be read.
      const probeUrl = URL.createObjectURL(file);
      try {
        const duration = await new Promise<number>((resolve, reject) => {
          const el = new Audio();
          el.preload = "metadata";
          el.onloadedmetadata = () => resolve(el.duration);
          el.onerror = () => reject(new Error("unreadable"));
          el.src = probeUrl;
        });
        if (Number.isFinite(duration) && duration > 5.25) {
          setStatus({
            kind: "error",
            text: `That clip runs ${duration.toFixed(1)} seconds — Discord's soundboard limit is 5.2 seconds. Trim it first (Discord's upload review or /dank upload can trim).`,
          });
          return;
        }
      } catch {
        // Metadata unreadable — let Discord's own check decide.
      } finally {
        URL.revokeObjectURL(probeUrl);
      }
      const dataUri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("The file could not be read."));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/dashboard/soundboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", name, sound: dataUri, volume: 1 }),
      });
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.sounds)) adopt(data.sounds, (data?.slots as SoundSlots | null) ?? null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "The upload failed.");
      setUploadName("");
      setUploadFile(null);
      setStatus({ kind: "saved", text: `Uploaded "${name}" — verified against Discord.` });
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "The upload failed." });
    } finally {
      setBusy(null);
    }
  };

  const custom = sounds.filter((s) => s.custom);
  const boardFull = slots !== null && slots.used >= slots.cap;
  const summary =
    state === "ready"
      ? slots
        ? `${slots.used} of ${slots.cap} clips (Boost Level ${slots.premiumTier})`
        : `${custom.length} server clip${custom.length === 1 ? "" : "s"}`
      : state === "loading"
        ? "Loading clips…"
        : "Clips unavailable";

  return (
    <Section
      id="soundboard"
      title="Soundboard clips"
      sub="This server's Discord soundboard sounds. Play them, rename them, set volume, delete them, and upload new clips — all here."
      summary={summary}
      openKey={openKey}
      setOpenKey={setOpenKey}
    >
      <p className="ds-dc-note">
        Every clip can be played right here — Discord serves the audio from its own servers. Uploading a
        ready-made clip works here too: MP3 or Ogg, at most 5.2 seconds and 512 KB, and the clip limit follows
        this server&apos;s boost level{slots ? ` — currently ${slots.cap} clips at Boost Level ${slots.premiumTier}` : ""}.
        The one thing that still lives in Discord is trimming a longer recording down to size — that needs the
        original recording in an editor (Discord&apos;s upload review, or /dank upload → Soundboard Clip).
      </p>
      {state === "ready" ? (
        <div className="ds-dc-edit-block">
          <div className="ds-dc-inline">
            <label className="ds-field ds-dc-grow">
              New clip name
              <input
                value={uploadName}
                maxLength={32}
                placeholder="e.g. airhorn"
                onChange={(e) => setUploadName(e.target.value)}
              />
            </label>
            <label className="ds-field ds-dc-grow">
              Clip file (MP3 or Ogg, ≤5.2s, ≤512 KB)
              <input
                type="file"
                accept=".mp3,.ogg,audio/mpeg,audio/ogg"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
          {boardFull ? (
            <p className="ds-empty-note">
              This server&apos;s soundboard is full — {slots?.used} of {slots?.cap} clips used (Boost Level{" "}
              {slots?.premiumTier}). Delete a clip to make room, or the server needs more boosts for more slots.
            </p>
          ) : null}
          <button
            type="button"
            className="ds-btn small primary"
            disabled={busy === "upload" || boardFull}
            onClick={() => void uploadSound()}
          >
            {busy === "upload" ? "Uploading…" : "Upload clip"}
          </button>
        </div>
      ) : null}
      {state === "loading" ? <p className="ds-empty-note">Loading clips…</p> : null}
      {state === "unavailable" ? (
        <div>
          <p className="ds-empty-note">{error || "The sound list could not be loaded."}</p>
          <button type="button" className="ds-btn" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}
      {state === "ready" && custom.length === 0 ? (
        <p className="ds-empty-note">No server clips yet — upload the first one above, or in Discord with /dank upload.</p>
      ) : null}
      {state === "ready" ? (
        <div className="ds-dc-list">
          {custom.map((sound) => {
            const draft = drafts[sound.id] || { name: sound.name, volume: sound.volume, emojiName: sound.emojiName };
            return (
              <div className="ds-dc-edit-block" key={sound.id}>
                <div className="ds-dc-inline">
                  <button
                    type="button"
                    className="ds-btn small"
                    aria-label={playingId === sound.id ? `Stop ${sound.name}` : `Play ${sound.name}`}
                    onClick={() => togglePlay(sound)}
                  >
                    {playingId === sound.id ? "Stop" : "Play"}
                  </button>
                  <label className="ds-field ds-dc-grow">
                    Name {!sound.available ? "(unavailable in Discord)" : ""}
                    <input
                      value={draft.name}
                      maxLength={32}
                      onChange={(e) =>
                        setDrafts({ ...drafts, [sound.id]: { ...draft, name: e.target.value } })
                      }
                    />
                  </label>
                  <label className="ds-field ds-dc-emoji-field">
                    Emoji
                    <input
                      value={sound.emojiId ? "custom" : draft.emojiName}
                      disabled={Boolean(sound.emojiId)}
                      maxLength={64}
                      onChange={(e) =>
                        setDrafts({ ...drafts, [sound.id]: { ...draft, emojiName: e.target.value } })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="ds-btn small danger"
                    disabled={busy === sound.id}
                    onClick={() => setConfirmDelete(sound)}
                  >
                    Delete
                  </button>
                </div>
                <label className="ds-field">
                  Volume — {Math.round(draft.volume * 100)}%
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={draft.volume}
                    onChange={(e) =>
                      setDrafts({ ...drafts, [sound.id]: { ...draft, volume: Number(e.target.value) } })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="ds-btn small primary"
                  disabled={busy === sound.id}
                  onClick={() => void saveSound(sound)}
                >
                  {busy === sound.id ? "Saving…" : "Save clip"}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
      {status ? (
        <p className={`ds-lvl-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
          {status.text}
        </p>
      ) : null}
      {confirmDelete ? (
        <div className="ds-dialog-scrim" role="presentation">
          <div className="ds-dialog" role="alertdialog" aria-label="Delete sound">
            <h3>Delete “{confirmDelete.name}”?</h3>
            <p>
              This removes the sound from the server&apos;s soundboard for everyone. It can&apos;t be undone —
              the clip would need a fresh upload.
            </p>
            <div className="ds-dialog-actions">
              <button type="button" className="ds-btn" onClick={() => setConfirmDelete(null)}>
                Keep it
              </button>
              <button
                type="button"
                className="ds-btn danger"
                disabled={busy === confirmDelete.id}
                onClick={() => void deleteSound(confirmDelete)}
              >
                {busy === confirmDelete.id ? "Deleting…" : "Delete sound"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Section>
  );
}
