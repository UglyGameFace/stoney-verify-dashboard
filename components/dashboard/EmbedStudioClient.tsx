"use client";

// Embed Studio editor (dashboard).
//
// A full editor for the bot's Embed Studio projects: message text,
// up to 10 embeds with every standard field, field lists, link
// buttons, a live Discord-style preview, and the whole library —
// per-staff drafts, templates, themes, saved media, published posts.
// All reads and writes go through /api/dashboard/embeds, which queues
// bot commands: the bot validates through embed_studio_core and
// verifies every write on re-read, and this page adopts the verified
// snapshot the bot returns instead of trusting its own edits.
//
// Role buttons and forms on a project are preserved untouched and
// called out on the page: their live controls are wired inside the
// Discord publish flow, so those projects publish from Discord. The
// editor never silently drops them.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  projectCharCount,
  type EmbedData,
  type EmbedProject,
  type EmbedSnapshot,
} from "@/lib/embedsLive";

type Status = { kind: "saved" | "error" | "info"; text: string } | null;
type LoadState = "loading" | "ready" | "unavailable";

const THEME_FIELDS = ["color", "author_name", "author_url", "author_icon", "footer", "footer_icon"] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function blankEmbed(): EmbedData {
  return {
    title: "",
    description: "",
    color: "5865F2",
    title_url: "",
    author_name: "",
    author_url: "",
    author_icon: "",
    footer: "",
    footer_icon: "",
    image: "",
    thumbnail: "",
    timestamp: false,
    fields: [],
  };
}

function formatWhen(epochSeconds: number): string {
  if (!epochSeconds) return "";
  return new Date(epochSeconds * 1000).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function EmbedStudioClient({ guildId }: { guildId: string }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState("");
  const [snapshot, setSnapshot] = useState<EmbedSnapshot | null>(null);
  const [actorId, setActorId] = useState("");
  const [project, setProject] = useState<EmbedProject | null>(null);
  const [active, setActive] = useState(0);
  const [sourceLabel, setSourceLabel] = useState("New project");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [templateName, setTemplateName] = useState("");
  const [themeName, setThemeName] = useState("");
  const [mediaName, setMediaName] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [channelId, setChannelId] = useState("");
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "draft" | "templates" | "themes" | "media";
    key: string;
    label: string;
  } | null>(null);
  const [publishNote, setPublishNote] = useState<{ jumpUrl: string; tracked: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoadState("loading");
    setLoadError("");
    try {
      const res = await fetch("/api/dashboard/embeds", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.snapshot) {
        throw new Error(data?.error || "The Embed Studio library could not be loaded.");
      }
      const snap = data.snapshot as EmbedSnapshot;
      setSnapshot(snap);
      setActorId(String(data.actorId || ""));
      setProject((current) => current ?? clone(snap.blankProject));
      setChannelId((current) => current || snap.channels[0]?.id || "");
      setLoadState("ready");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "The Embed Studio library could not be loaded.");
      setLoadState("unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const post = useCallback(
    async (action: string, payload: Record<string, unknown>) => {
      const res = await fetch("/api/dashboard/embeds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "The bot could not complete that.");
      }
      return data as Record<string, unknown>;
    },
    []
  );

  const adoptSnapshot = useCallback((data: Record<string, unknown>) => {
    const snap = data.snapshot as EmbedSnapshot | undefined;
    if (snap) setSnapshot(snap);
  }, []);

  const edit = useCallback((next: EmbedProject) => {
    setProject(next);
    setDirty(true);
    setPublishNote(null);
    setConfirmPublish(false);
  }, []);

  const loadProject = useCallback(
    (incoming: EmbedProject, label: string) => {
      setProject(clone(incoming));
      setActive(0);
      setSourceLabel(label);
      setDirty(false);
      setStatus({ kind: "info", text: `Loaded ${label}.` });
      setPublishNote(null);
    },
    []
  );

  const embed: EmbedData | null = project ? project.embeds[Math.min(active, project.embeds.length - 1)] : null;
  const charCount = useMemo(() => (project ? projectCharCount(project) : 0), [project]);
  const hasControls = Boolean(project && (project.role_actions.length > 0 || project.form));
  const myDraft = snapshot?.library.drafts.find((d) => d.ownerId === actorId) ?? null;

  const patchEmbed = (patch: Partial<EmbedData>) => {
    if (!project || !embed) return;
    const next = clone(project);
    Object.assign(next.embeds[Math.min(active, next.embeds.length - 1)], patch);
    edit(next);
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setStatus(null);
    try {
      await fn();
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "That didn't go through." });
    } finally {
      setBusy(null);
    }
  };

  const saveDraft = () =>
    runAction("draft", async () => {
      if (!project) return;
      const data = await post("save_draft", { project, channel_id: channelId || "" });
      adoptSnapshot(data);
      setDirty(false);
      setSourceLabel("Your saved draft");
      setStatus({ kind: "saved", text: "Draft saved — the bot read it back and verified it." });
    });

  const saveTemplate = () =>
    runAction("template", async () => {
      if (!project) return;
      const name = templateName.trim();
      if (!name) throw new Error("Give the template a name first.");
      const data = await post("save_template", { name, project });
      adoptSnapshot(data);
      setTemplateName("");
      setStatus({ kind: "saved", text: `Template "${name}" saved and verified.` });
    });

  const saveTheme = () =>
    runAction("theme", async () => {
      if (!embed) return;
      const name = themeName.trim();
      if (!name) throw new Error("Give the theme a name first.");
      const style: Record<string, string> = {};
      for (const field of THEME_FIELDS) style[field] = embed[field];
      const data = await post("save_theme", { name, style });
      adoptSnapshot(data);
      setThemeName("");
      setStatus({ kind: "saved", text: `Theme "${name}" saved from this embed's style.` });
    });

  const applyStyle = (style: Record<string, string>, label: string) => {
    if (!project) return;
    const next = clone(project);
    for (const e of next.embeds) {
      for (const field of THEME_FIELDS) {
        if (typeof style[field] === "string") e[field] = style[field];
      }
    }
    edit(next);
    setStatus({ kind: "info", text: `${label} applied to every embed. Save the draft or template to keep it.` });
  };

  const saveMedia = () =>
    runAction("media", async () => {
      const name = mediaName.trim();
      const url = mediaUrl.trim();
      if (!name || !url) throw new Error("A saved image needs a name and an HTTPS link.");
      const data = await post("save_media", { name, url });
      adoptSnapshot(data);
      setMediaName("");
      setMediaUrl("");
      setStatus({ kind: "saved", text: `Image "${name}" saved to the media library.` });
    });

  const doDelete = () =>
    runAction("delete", async () => {
      if (!confirmDelete) return;
      const target = confirmDelete;
      setConfirmDelete(null);
      const data =
        target.kind === "draft"
          ? await post("delete_draft", { owner_id: target.key })
          : await post("delete_item", { section: target.kind, key: target.key });
      adoptSnapshot(data);
      setStatus({ kind: "saved", text: `Deleted ${target.label}.` });
    });

  const publish = () =>
    runAction("publish", async () => {
      if (!project) return;
      if (!channelId) throw new Error("Pick a channel to post to first.");
      const data = await post("publish", { project, channel_id: channelId });
      adoptSnapshot(data);
      setConfirmPublish(false);
      setPublishNote({ jumpUrl: String(data.jumpUrl || ""), tracked: data.tracked === true });
      setStatus({
        kind: "saved",
        text: `Posted to #${String(data.channelName || "channel")}.`,
      });
    });

  if (loadState === "loading") {
    return (
      <div>
        <p className="ds-empty-note">Loading the Embed Studio…</p>
      </div>
    );
  }
  if (loadState === "unavailable" || !snapshot || !project || !embed) {
    return (
      <div>
        <p className="ds-empty-note">{loadError || "The Embed Studio library is unavailable."}</p>
        <button type="button" className="ds-btn small" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }

  const channelName = snapshot.channels.find((c) => c.id === channelId)?.name || "";

  return (
    <div className="ds-emb-page">
      <div className="ds-page-head">
        <a className="ds-btn small" href={`/dashboard/${guildId}/design`}>
          Back to Design &amp; Content
        </a>
        <h1>Embed Studio</h1>
        <p>
          Editing: <strong>{sourceLabel}</strong>
          {dirty ? " · unsaved changes" : ""}
          {myDraft ? ` · your saved draft is version ${myDraft.version}` : ""}
        </p>
      </div>

      {status ? (
        <p className={`ds-lvl-status ${status.kind === "error" ? "error" : "saved"}`} role="status">
          {status.text}
        </p>
      ) : null}

      <section className="ds-card ds-emb-library">
        <h2 className="ds-emb-h">Library</h2>
        <div className="ds-emb-librow">
          <button
            type="button"
            className="ds-btn small"
            onClick={() => loadProject(snapshot.blankProject, "New project")}
          >
            New blank project
          </button>
        </div>
        {snapshot.library.drafts.length ? (
          <>
            <h3 className="ds-emb-h3">Drafts ({snapshot.library.drafts.length} of {snapshot.limits.drafts})</h3>
            <ul className="ds-emb-list">
              {snapshot.library.drafts.map((draft) => (
                <li key={draft.ownerId} className="ds-emb-item">
                  <span className="ds-emb-item-main">
                    <strong>{draft.title || "Untitled draft"}</strong>
                    <span className="ds-emb-item-sub">
                      {draft.ownerId === actorId ? "Your draft" : `${draft.ownerName || "Staff"}'s draft`} · v
                      {draft.version}
                      {draft.updatedAt ? ` · ${formatWhen(draft.updatedAt)}` : ""}
                      {draft.problem ? ` · can't be read: ${draft.problem}` : ""}
                    </span>
                  </span>
                  <span className="ds-emb-item-actions">
                    <button
                      type="button"
                      className="ds-btn small"
                      disabled={!draft.project}
                      onClick={() =>
                        draft.project &&
                        loadProject(
                          draft.project,
                          draft.ownerId === actorId ? "Your saved draft" : `${draft.ownerName || "Staff"}'s draft`
                        )
                      }
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      className="ds-btn small danger"
                      onClick={() =>
                        setConfirmDelete({
                          kind: "draft",
                          key: draft.ownerId,
                          label: `${draft.ownerId === actorId ? "your" : `${draft.ownerName || "that"}'s`} draft`,
                        })
                      }
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {snapshot.library.templates.length ? (
          <>
            <h3 className="ds-emb-h3">
              Templates ({snapshot.library.templates.length} of {snapshot.limits.templates})
            </h3>
            <ul className="ds-emb-list">
              {snapshot.library.templates.map((template) => (
                <li key={template.key} className="ds-emb-item">
                  <span className="ds-emb-item-main">
                    <strong>{template.name}</strong>
                    <span className="ds-emb-item-sub">
                      {template.title || "Untitled"}
                      {template.problem ? ` · can't be read: ${template.problem}` : ""}
                    </span>
                  </span>
                  <span className="ds-emb-item-actions">
                    <button
                      type="button"
                      className="ds-btn small"
                      disabled={!template.project}
                      onClick={() =>
                        template.project && loadProject(template.project, `Template "${template.name}"`)
                      }
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      className="ds-btn small danger"
                      onClick={() =>
                        setConfirmDelete({ kind: "templates", key: template.key, label: `template "${template.name}"` })
                      }
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {snapshot.library.published.length ? (
          <>
            <h3 className="ds-emb-h3">Published posts (recent)</h3>
            <ul className="ds-emb-list">
              {snapshot.library.published.map((post) => (
                <li key={post.key} className="ds-emb-item">
                  <span className="ds-emb-item-main">
                    <strong>{post.title || "Embed post"}</strong>
                    <span className="ds-emb-item-sub">
                      {post.hasRoleActions ? "Role panel · " : ""}
                      {post.hasForm ? "Form post · " : ""}
                      posted by a staff member
                    </span>
                  </span>
                  {post.jumpUrl ? (
                    <a className="ds-btn small" href={post.jumpUrl} target="_blank" rel="noreferrer">
                      Open in Discord
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <div className="ds-emb-grid">
        <section className="ds-card ds-emb-form">
          <h2 className="ds-emb-h">Message text</h2>
          <label className="ds-field">
            Plain text above the embeds ({project.content.length}/2000)
            <textarea
              rows={3}
              maxLength={2000}
              value={project.content}
              placeholder="Optional — the message text sent with the embeds"
              onChange={(e) => {
                const next = clone(project);
                next.content = e.target.value;
                edit(next);
              }}
            />
          </label>
          <p className="ds-emb-note">
            Smart text fills in when the post goes out:{" "}
            {snapshot.smartTokens.map((t) => (
              <code key={t.token} className="ds-emb-code">
                {t.token}
              </code>
            ))}
          </p>

          <h2 className="ds-emb-h">Embeds</h2>
          <div className="ds-emb-tabs">
            {project.embeds.map((e, i) => (
              <button
                key={i}
                type="button"
                className={`ds-btn small${i === active ? " primary" : ""}`}
                onClick={() => setActive(i)}
              >
                {i + 1}
              </button>
            ))}
            <button
              type="button"
              className="ds-btn small"
              disabled={project.embeds.length >= 10}
              onClick={() => {
                const next = clone(project);
                next.embeds.push(blankEmbed());
                edit(next);
                setActive(next.embeds.length - 1);
              }}
            >
              Add embed
            </button>
            <button
              type="button"
              className="ds-btn small"
              onClick={() => {
                const next = clone(project);
                next.embeds.splice(active + 1, 0, clone(next.embeds[active]));
                edit(next);
                setActive(active + 1);
              }}
            >
              Duplicate
            </button>
            <button
              type="button"
              className="ds-btn small danger"
              disabled={project.embeds.length <= 1}
              onClick={() => {
                const next = clone(project);
                next.embeds.splice(active, 1);
                edit(next);
                setActive(Math.max(0, active - 1));
              }}
            >
              Remove
            </button>
          </div>

          <div className="ds-emb-fields">
            <label className="ds-field">
              Title ({embed.title.length}/256)
              <input maxLength={256} value={embed.title} onChange={(e) => patchEmbed({ title: e.target.value })} />
            </label>
            <label className="ds-field">
              Title link (HTTPS)
              <input
                value={embed.title_url}
                placeholder="https://…"
                onChange={(e) => patchEmbed({ title_url: e.target.value })}
              />
            </label>
            <label className="ds-field">
              Description ({embed.description.length}/4096)
              <textarea
                rows={6}
                maxLength={4096}
                value={embed.description}
                onChange={(e) => patchEmbed({ description: e.target.value })}
              />
            </label>
            <div className="ds-emb-inline">
              <label className="ds-field ds-emb-grow">
                Color (hex)
                <input
                  value={embed.color}
                  maxLength={7}
                  onChange={(e) => patchEmbed({ color: e.target.value.replace(/^#/, "").toUpperCase() })}
                />
              </label>
              <label className="ds-field">
                Pick
                <input
                  type="color"
                  value={`#${/^[0-9A-Fa-f]{6}$/.test(embed.color) ? embed.color : "5865F2"}`}
                  onChange={(e) => patchEmbed({ color: e.target.value.replace(/^#/, "").toUpperCase() })}
                />
              </label>
            </div>
            <label className="ds-field">
              Author name ({embed.author_name.length}/256)
              <input
                maxLength={256}
                value={embed.author_name}
                onChange={(e) => patchEmbed({ author_name: e.target.value })}
              />
            </label>
            <div className="ds-emb-inline">
              <label className="ds-field ds-emb-grow">
                Author icon (HTTPS)
                <input
                  value={embed.author_icon}
                  placeholder="https://…"
                  onChange={(e) => patchEmbed({ author_icon: e.target.value })}
                />
              </label>
              <label className="ds-field ds-emb-grow">
                Author link (HTTPS)
                <input
                  value={embed.author_url}
                  placeholder="https://…"
                  onChange={(e) => patchEmbed({ author_url: e.target.value })}
                />
              </label>
            </div>
            <label className="ds-field">
              Image (HTTPS)
              <input
                value={embed.image}
                placeholder="https://…"
                onChange={(e) => patchEmbed({ image: e.target.value })}
              />
            </label>
            <label className="ds-field">
              Thumbnail (HTTPS)
              <input
                value={embed.thumbnail}
                placeholder="https://…"
                onChange={(e) => patchEmbed({ thumbnail: e.target.value })}
              />
            </label>
            <label className="ds-field">
              Footer ({embed.footer.length}/2048)
              <input
                maxLength={2048}
                value={embed.footer}
                onChange={(e) => patchEmbed({ footer: e.target.value })}
              />
            </label>
            <div className="ds-emb-inline">
              <label className="ds-field ds-emb-grow">
                Footer icon (HTTPS)
                <input
                  value={embed.footer_icon}
                  placeholder="https://…"
                  onChange={(e) => patchEmbed({ footer_icon: e.target.value })}
                />
              </label>
              <label className="ds-field ds-emb-check">
                <input
                  type="checkbox"
                  checked={embed.timestamp}
                  onChange={(e) => patchEmbed({ timestamp: e.target.checked })}
                />
                Show timestamp
              </label>
            </div>
          </div>

          <h3 className="ds-emb-h3">Fields ({embed.fields.length}/25)</h3>
          {embed.fields.map((field, i) => (
            <div key={i} className="ds-emb-fieldrow">
              <input
                aria-label="Field name"
                maxLength={256}
                placeholder="Name"
                value={field.name}
                onChange={(e) => {
                  const next = clone(project);
                  next.embeds[active].fields[i].name = e.target.value;
                  edit(next);
                }}
              />
              <input
                aria-label="Field value"
                maxLength={1024}
                placeholder="Text"
                value={field.value}
                onChange={(e) => {
                  const next = clone(project);
                  next.embeds[active].fields[i].value = e.target.value;
                  edit(next);
                }}
              />
              <label className="ds-emb-check">
                <input
                  type="checkbox"
                  checked={field.inline}
                  onChange={(e) => {
                    const next = clone(project);
                    next.embeds[active].fields[i].inline = e.target.checked;
                    edit(next);
                  }}
                />
                Inline
              </label>
              <button
                type="button"
                className="ds-btn small danger"
                onClick={() => {
                  const next = clone(project);
                  next.embeds[active].fields.splice(i, 1);
                  edit(next);
                }}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="ds-btn small"
            disabled={embed.fields.length >= 25}
            onClick={() => {
              const next = clone(project);
              next.embeds[active].fields.push({ name: "", value: "", inline: false });
              edit(next);
            }}
          >
            Add field
          </button>

          <h3 className="ds-emb-h3">Link buttons ({project.links.length}/5)</h3>
          {project.links.map((link, i) => (
            <div key={i} className="ds-emb-fieldrow">
              <input
                aria-label="Button label"
                maxLength={80}
                placeholder="Label"
                value={link.label}
                onChange={(e) => {
                  const next = clone(project);
                  next.links[i].label = e.target.value;
                  edit(next);
                }}
              />
              <input
                aria-label="Button link"
                placeholder="https://…"
                value={link.url}
                onChange={(e) => {
                  const next = clone(project);
                  next.links[i].url = e.target.value;
                  edit(next);
                }}
              />
              <button
                type="button"
                className="ds-btn small danger"
                onClick={() => {
                  const next = clone(project);
                  next.links.splice(i, 1);
                  edit(next);
                }}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="ds-btn small"
            disabled={project.links.length >= 5}
            onClick={() => {
              const next = clone(project);
              next.links.push({ label: "", url: "" });
              edit(next);
            }}
          >
            Add link button
          </button>

          {hasControls ? (
            <p className="ds-emb-note">
              This project also carries{" "}
              {project.role_actions.length > 0 ? `${project.role_actions.length} self-role button(s)` : ""}
              {project.role_actions.length > 0 && project.form ? " and " : ""}
              {project.form ? "a form" : ""} from the Discord Studio. Editing here keeps them exactly as they
              are — but publish this project from Discord, where those controls are wired live.
            </p>
          ) : null}

          <p className={`ds-emb-count${charCount > 6000 ? " over" : ""}`}>
            Embed text: {charCount} / 6000 characters (Discord&apos;s combined limit)
          </p>
        </section>

        <section className="ds-card ds-emb-side">
          <h2 className="ds-emb-h">Preview</h2>
          <EmbedPreview project={project} />
          <p className="ds-emb-note">
            Smart-text tokens like {"{server.name}"} are filled in with the real values when the post goes out.
          </p>

          <h3 className="ds-emb-h3">Themes</h3>
          <div className="ds-emb-librow">
            {snapshot.themePresets.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className="ds-btn small"
                onClick={() => applyStyle(preset.style, `Preset "${preset.label}"`)}
              >
                {preset.label}
              </button>
            ))}
            {snapshot.library.themes.map((theme) => (
              <span key={theme.key} className="ds-emb-chipwrap">
                <button
                  type="button"
                  className="ds-btn small"
                  onClick={() => applyStyle(theme.style, `Theme "${theme.name}"`)}
                >
                  {theme.name}
                </button>
                <button
                  type="button"
                  className="ds-btn small danger"
                  aria-label={`Delete theme ${theme.name}`}
                  onClick={() => setConfirmDelete({ kind: "themes", key: theme.key, label: `theme "${theme.name}"` })}
                >
                  Delete
                </button>
              </span>
            ))}
          </div>
          <div className="ds-emb-inline">
            <label className="ds-field ds-emb-grow">
              Save this embed&apos;s style as a theme
              <input
                maxLength={60}
                value={themeName}
                placeholder="Theme name"
                onChange={(e) => setThemeName(e.target.value)}
              />
            </label>
            <button type="button" className="ds-btn small" disabled={busy === "theme"} onClick={() => void saveTheme()}>
              {busy === "theme" ? "Saving…" : "Save theme"}
            </button>
          </div>

          <h3 className="ds-emb-h3">Saved images ({snapshot.library.media.length} of {snapshot.limits.media})</h3>
          {snapshot.library.media.length ? (
            <ul className="ds-emb-list">
              {snapshot.library.media.map((item) => (
                <li key={item.key} className="ds-emb-item">
                  <span className="ds-emb-item-main">
                    <strong>{item.name}</strong>
                    <span className="ds-emb-item-sub">{item.url}</span>
                  </span>
                  <span className="ds-emb-item-actions">
                    {(
                      [
                        ["image", "Image"],
                        ["thumbnail", "Thumb"],
                        ["author_icon", "Author icon"],
                        ["footer_icon", "Footer icon"],
                      ] as const
                    ).map(([target, label]) => (
                      <button
                        key={target}
                        type="button"
                        className="ds-btn small"
                        onClick={() => patchEmbed({ [target]: item.url } as Partial<EmbedData>)}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="ds-btn small danger"
                      onClick={() =>
                        setConfirmDelete({ kind: "media", key: item.key, label: `image "${item.name}"` })
                      }
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="ds-emb-inline">
            <label className="ds-field ds-emb-grow">
              Image name
              <input maxLength={60} value={mediaName} onChange={(e) => setMediaName(e.target.value)} />
            </label>
            <label className="ds-field ds-emb-grow">
              Image link (HTTPS)
              <input
                value={mediaUrl}
                placeholder="https://…"
                onChange={(e) => setMediaUrl(e.target.value)}
              />
            </label>
            <button type="button" className="ds-btn small" disabled={busy === "media"} onClick={() => void saveMedia()}>
              {busy === "media" ? "Saving…" : "Save image"}
            </button>
          </div>

          <h3 className="ds-emb-h3">Save</h3>
          <div className="ds-emb-librow">
            <button
              type="button"
              className="ds-btn small primary"
              disabled={busy === "draft"}
              onClick={() => void saveDraft()}
            >
              {busy === "draft" ? "Saving…" : myDraft ? "Save my draft" : "Save as my draft"}
            </button>
          </div>
          <div className="ds-emb-inline">
            <label className="ds-field ds-emb-grow">
              Save as template
              <input
                maxLength={60}
                value={templateName}
                placeholder="Template name"
                onChange={(e) => setTemplateName(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="ds-btn small"
              disabled={busy === "template"}
              onClick={() => void saveTemplate()}
            >
              {busy === "template" ? "Saving…" : "Save template"}
            </button>
          </div>

          <h3 className="ds-emb-h3">Publish</h3>
          <label className="ds-field">
            Channel
            <select value={channelId} onChange={(e) => setChannelId(e.target.value)}>
              {snapshot.channels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  #{channel.name}
                </option>
              ))}
            </select>
          </label>
          {hasControls ? (
            <p className="ds-emb-note">
              This project has role buttons or a form — publish it from the Discord Studio, where those
              controls are wired live.
            </p>
          ) : confirmPublish ? (
            <div className="ds-emb-librow">
              <span>
                Post this to <strong>#{channelName}</strong> now?
              </span>
              <button
                type="button"
                className="ds-btn small primary"
                disabled={busy === "publish"}
                onClick={() => void publish()}
              >
                {busy === "publish" ? "Posting…" : "Yes, post it"}
              </button>
              <button type="button" className="ds-btn small" onClick={() => setConfirmPublish(false)}>
                Not yet
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ds-btn small primary"
              disabled={!channelId}
              onClick={() => setConfirmPublish(true)}
            >
              Publish…
            </button>
          )}
          {publishNote ? (
            <p className="ds-emb-note">
              Posted.{" "}
              {publishNote.jumpUrl ? (
                <a href={publishNote.jumpUrl} target="_blank" rel="noreferrer">
                  Open the post in Discord
                </a>
              ) : null}{" "}
              {publishNote.tracked
                ? "It's in the published list above."
                : "The post went out, but saving it to the published list failed — keep the message link."}
            </p>
          ) : null}
        </section>
      </div>

      {confirmDelete ? (
        <div className="ds-dialog-scrim" role="presentation">
          <div className="ds-dialog" role="alertdialog" aria-label="Confirm delete">
            <h3>Delete {confirmDelete.label}?</h3>
            <p>This removes it from the server&apos;s Embed Studio library for everyone. It can&apos;t be undone.</p>
            <div className="ds-dialog-actions">
              <button type="button" className="ds-btn" onClick={() => setConfirmDelete(null)}>
                Keep it
              </button>
              <button
                type="button"
                className="ds-btn danger"
                disabled={busy === "delete"}
                onClick={() => void doDelete()}
              >
                {busy === "delete" ? "Deleting…" : "Delete it"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EmbedPreview({ project }: { project: EmbedProject }) {
  return (
    <div className="ds-emb-preview">
      {project.content ? <p className="ds-emb-pv-content">{project.content}</p> : null}
      {project.embeds.map((embed, i) => (
        <div
          key={i}
          className="ds-emb-pv-embed"
          style={{ borderLeftColor: `#${/^[0-9A-Fa-f]{6}$/.test(embed.color) ? embed.color : "5865F2"}` }}
        >
          <div className="ds-emb-pv-main">
            {embed.author_name ? (
              <p className="ds-emb-pv-author">
                {embed.author_icon ? <img src={embed.author_icon} alt="" className="ds-emb-pv-authoricon" /> : null}
                {embed.author_name}
              </p>
            ) : null}
            {embed.title ? (
              <p className="ds-emb-pv-title">
                {embed.title_url ? (
                  <a href={embed.title_url} target="_blank" rel="noreferrer">
                    {embed.title}
                  </a>
                ) : (
                  embed.title
                )}
              </p>
            ) : null}
            {embed.description ? <p className="ds-emb-pv-desc">{embed.description}</p> : null}
            {embed.fields.length ? (
              <div className="ds-emb-pv-fields">
                {embed.fields.map((field, j) => (
                  <div key={j} className={`ds-emb-pv-field${field.inline ? " inline" : ""}`}>
                    <p className="ds-emb-pv-fieldname">{field.name || "Field name"}</p>
                    <p className="ds-emb-pv-fieldvalue">{field.value || "Field text"}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {embed.image ? <img src={embed.image} alt="" className="ds-emb-pv-image" /> : null}
            {embed.footer || embed.timestamp ? (
              <p className="ds-emb-pv-footer">
                {embed.footer_icon ? <img src={embed.footer_icon} alt="" className="ds-emb-pv-footericon" /> : null}
                {embed.footer}
                {embed.footer && embed.timestamp ? " · " : ""}
                {embed.timestamp ? "Today" : ""}
              </p>
            ) : null}
          </div>
          {embed.thumbnail ? <img src={embed.thumbnail} alt="" className="ds-emb-pv-thumb" /> : null}
        </div>
      ))}
      {project.links.length ? (
        <div className="ds-emb-pv-links">
          {project.links.map((link, i) => (
            <span key={i} className="ds-emb-pv-linkbtn">
              {link.label || "Button"}
            </span>
          ))}
        </div>
      ) : null}
      {project.role_actions.length ? (
        <div className="ds-emb-pv-links">
          {project.role_actions.map((role, i) => (
            <span key={i} className="ds-emb-pv-linkbtn role">
              {role.label || "Role"}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
