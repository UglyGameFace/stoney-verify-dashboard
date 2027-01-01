// Embed Studio editor types + normalization (dashboard).
//
// The Studio library lives behind the bot's own storage helpers, so
// the editor page reads and writes through the bot-command queue
// (app/api/dashboard/embeds): the bot validates every project through
// embed_studio_core, writes through the Studio's own save path, and
// verifies each write on re-read. The shapes below mirror
// stoney_verify/embed_dashboard.py exactly; normalization here never
// invents a value — a project the bot marked invalid arrives with
// project: null and its problem text, and the page says so.

export type EmbedField = { name: string; value: string; inline: boolean };

export type EmbedData = {
  title: string;
  description: string;
  color: string;
  title_url: string;
  author_name: string;
  author_url: string;
  author_icon: string;
  footer: string;
  footer_icon: string;
  image: string;
  thumbnail: string;
  timestamp: boolean;
  fields: EmbedField[];
};

export type EmbedProject = {
  version: number;
  content: string;
  embeds: EmbedData[];
  links: { label: string; url: string }[];
  role_mode: string;
  role_actions: { role_id: string; label: string }[];
  form: {
    title: string;
    button_label: string;
    questions: { label: string; placeholder: string; style: string; required: boolean }[];
  } | null;
};

export type EmbedDraft = {
  ownerId: string;
  ownerName: string;
  version: number;
  updatedAt: number;
  channelId: string;
  postKey: string;
  title: string;
  project: EmbedProject | null;
  problem: string | null;
};

export type EmbedTemplate = {
  key: string;
  name: string;
  title: string;
  project: EmbedProject | null;
  problem: string | null;
};

export type EmbedTheme = { key: string; name: string; style: Record<string, string> };
export type EmbedMediaItem = { key: string; name: string; url: string };

export type EmbedPublished = {
  key: string;
  channelId: string;
  messageId: string;
  by: string;
  title: string;
  hasRoleActions: boolean;
  hasForm: boolean;
  jumpUrl: string;
};

export type EmbedLibrary = {
  revision: number;
  drafts: EmbedDraft[];
  templates: EmbedTemplate[];
  themes: EmbedTheme[];
  media: EmbedMediaItem[];
  published: EmbedPublished[];
};

export type EmbedSnapshot = {
  library: EmbedLibrary;
  channels: { id: string; name: string }[];
  limits: { templates: number; themes: number; media: number; drafts: number };
  themePresets: { key: string; label: string; style: Record<string, string> }[];
  smartTokens: { token: string; label: string }[];
  blankProject: EmbedProject;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function embedFromRaw(raw: unknown): EmbedData {
  const e = isRecord(raw) ? raw : {};
  const fields = Array.isArray(e.fields) ? e.fields : [];
  return {
    title: str(e.title),
    description: str(e.description),
    color: str(e.color) || "5865F2",
    title_url: str(e.title_url),
    author_name: str(e.author_name),
    author_url: str(e.author_url),
    author_icon: str(e.author_icon),
    footer: str(e.footer),
    footer_icon: str(e.footer_icon),
    image: str(e.image),
    thumbnail: str(e.thumbnail),
    timestamp: e.timestamp === true,
    fields: fields.filter(isRecord).map((f) => ({
      name: str(f.name),
      value: str(f.value),
      inline: f.inline === true,
    })),
  };
}

export function projectFromRaw(raw: unknown): EmbedProject | null {
  if (!isRecord(raw)) return null;
  const embeds = Array.isArray(raw.embeds) ? raw.embeds : [];
  if (embeds.length === 0) return null;
  const links = Array.isArray(raw.links) ? raw.links : [];
  const roleActions = Array.isArray(raw.role_actions) ? raw.role_actions : [];
  const form = isRecord(raw.form) ? raw.form : null;
  return {
    version: 1,
    content: str(raw.content),
    embeds: embeds.map(embedFromRaw),
    links: links.filter(isRecord).map((l) => ({ label: str(l.label), url: str(l.url) })),
    role_mode: str(raw.role_mode) || "buttons",
    role_actions: roleActions
      .filter(isRecord)
      .map((r) => ({ role_id: str(r.role_id), label: str(r.label) })),
    form: form
      ? {
          title: str(form.title),
          button_label: str(form.button_label),
          questions: (Array.isArray(form.questions) ? form.questions : [])
            .filter(isRecord)
            .map((q) => ({
              label: str(q.label),
              placeholder: str(q.placeholder),
              style: str(q.style) || "short",
              required: q.required !== false,
            })),
        }
      : null,
  };
}

export function embedSnapshotFromResult(raw: unknown): EmbedSnapshot | null {
  if (!isRecord(raw) || !isRecord(raw.library)) return null;
  const lib = raw.library;
  const rows = <T,>(value: unknown, map: (row: Record<string, unknown>) => T): T[] =>
    (Array.isArray(value) ? value : []).filter(isRecord).map(map);
  const library: EmbedLibrary = {
    revision: Number(lib.revision) || 0,
    drafts: rows(lib.drafts, (d) => ({
      ownerId: str(d.owner_id),
      ownerName: str(d.owner_name),
      version: Number(d.version) || 0,
      updatedAt: Number(d.updated_at) || 0,
      channelId: str(d.channel_id),
      postKey: str(d.post_key),
      title: str(d.title),
      project: projectFromRaw(d.project),
      problem: typeof d.problem === "string" ? d.problem : null,
    })),
    templates: rows(lib.templates, (t) => ({
      key: str(t.key),
      name: str(t.name),
      title: str(t.title),
      project: projectFromRaw(t.project),
      problem: typeof t.problem === "string" ? t.problem : null,
    })),
    themes: rows(lib.themes, (t) => ({
      key: str(t.key),
      name: str(t.name),
      style: isRecord(t.style)
        ? Object.fromEntries(Object.entries(t.style).map(([k, v]) => [k, str(v)]))
        : {},
    })),
    media: rows(lib.media, (m) => ({ key: str(m.key), name: str(m.name), url: str(m.url) })),
    published: rows(lib.published, (p) => ({
      key: str(p.key),
      channelId: str(p.channel_id),
      messageId: str(p.message_id),
      by: str(p.by),
      title: str(p.title),
      hasRoleActions: p.has_role_actions === true,
      hasForm: p.has_form === true,
      jumpUrl: str(p.jump_url),
    })),
  };
  const limits = isRecord(raw.limits) ? raw.limits : {};
  return {
    library,
    channels: rows(raw.channels, (c) => ({ id: str(c.id), name: str(c.name) })).filter((c) => c.id),
    limits: {
      templates: Number(limits.templates) || 12,
      themes: Number(limits.themes) || 8,
      media: Number(limits.media) || 50,
      drafts: Number(limits.drafts) || 8,
    },
    themePresets: rows(raw.theme_presets, (p) => ({
      key: str(p.key),
      label: str(p.label),
      style: isRecord(p.style)
        ? Object.fromEntries(Object.entries(p.style).map(([k, v]) => [k, str(v)]))
        : {},
    })),
    smartTokens: rows(raw.smart_tokens, (t) => ({ token: str(t.token), label: str(t.label) })),
    blankProject: projectFromRaw(raw.blank_project) ?? {
      version: 1,
      content: "",
      embeds: [embedFromRaw({ title: "Your headline", description: "Write your message here.", color: "5865F2" })],
      links: [],
      role_mode: "buttons",
      role_actions: [],
      form: null,
    },
  };
}

/** Combined embed character count, mirroring embed_studio_core's rule. */
export function projectCharCount(project: EmbedProject): number {
  let total = 0;
  for (const embed of project.embeds) {
    total += embed.title.length + embed.description.length + embed.author_name.length + embed.footer.length;
    for (const field of embed.fields) total += field.name.length + field.value.length;
  }
  return total;
}
