// Design & Content (revamp Slice 9) — types + normalizers that mirror
// the bot's own service parsers, key for key. Every system on this page
// stores its settings in the canonical guild config (the same store
// Protection writes through lib/guildConfig.ts):
//
//   custom_commands_v1   stoney_verify/custom_commands_service.py
//   reaction_roles_v1    stoney_verify/reaction_roles_service.py
//   temp_voice_v1        stoney_verify/temp_voice_service.py
//   welcome_*            stoney_verify/welcome_message.py +
//                        welcome_card_service.py (flat config keys)
//   exit_card_*          stoney_verify/exit_card_service.py
//   ticket_transcripts_v1 + transcripts_channel_id
//                        stoney_verify/ticket_transcripts_service.py
//   embed_studio_v1      stoney_verify/embed_studio_core.py (read-only
//                        summary here; the Studio editor stays in
//                        Discord — see the page copy)
//
// The normalizers below reproduce the bot parsers' cleaning rules
// (caps, dedupe, clamps) so what the page shows is what the bot runs,
// and a save is only reported after the route re-reads the config and
// the parsed read-back matches what was asked for.

export type ContentChannelOption = { id: string; name: string; kind: "text" | "voice" | "announcement" };
export type ContentRoleOption = { id: string; name: string };

// ---------------------------------------------------------------------
// Custom commands + autoresponders (custom_commands_service.py)
// ---------------------------------------------------------------------

export const CC_MAX_COMMANDS = 25;
export const CC_MAX_RESPONDERS = 25;
export const CC_MAX_NAME_LENGTH = 32;
export const CC_MAX_KEYWORD_LENGTH = 100;
export const CC_MAX_TEXT_LENGTH = 1000;
export const CC_DEFAULT_COMMAND_COOLDOWN = 10;
export const CC_DEFAULT_RESPONDER_COOLDOWN = 60;
export const CC_MAX_COOLDOWN = 3600;
export const CC_ALLOWED_VARIABLES = ["user", "server", "count"] as const;

const CC_NAME_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export type CustomCommandRow = { name: string; text: string; cooldownSeconds: number; count: number };
export type AutoResponderRow = { keyword: string; text: string; cooldownSeconds: number; count: number };
export type CustomCommandsSettings = { commands: CustomCommandRow[]; responders: AutoResponderRow[] };

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function ccCleanName(value: unknown): string {
  let text = clean(value).toLowerCase();
  if (text.startsWith("!")) text = text.slice(1).trim();
  return text.slice(0, CC_MAX_NAME_LENGTH);
}

export function ccNameError(value: unknown): string {
  const name = ccCleanName(value);
  if (!name) return "Give the command a name first (letters and numbers, like: rules).";
  if (!CC_NAME_RE.test(name)) {
    return "That name won't work. Use 2–32 letters, numbers, dashes or underscores, starting with a letter or number — no spaces.";
  }
  return "";
}

export function ccCleanKeyword(value: unknown): string {
  return clean(value).slice(0, CC_MAX_KEYWORD_LENGTH);
}

export function ccCleanText(value: unknown): string {
  return clean(value).slice(0, CC_MAX_TEXT_LENGTH);
}

export function ccUnknownVariables(text: unknown): string[] {
  const found: string[] = [];
  const source = String(text ?? "");
  for (const match of source.matchAll(/\{([^{}]*)\}/g)) {
    const name = match[1].trim().toLowerCase();
    if (!(CC_ALLOWED_VARIABLES as readonly string[]).includes(name) && !found.includes(name)) {
      found.push(name);
    }
  }
  return found;
}

export function ccCleanCooldown(value: unknown, fallback: number): number {
  const n = Number(String(value ?? "").trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(CC_MAX_COOLDOWN, Math.trunc(n)));
}

function safeCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

export function parseCustomCommands(raw: unknown): CustomCommandsSettings {
  const payload = isRecord(raw) ? raw : {};
  const commands: CustomCommandRow[] = [];
  const seen = new Set<string>();
  if (Array.isArray(payload.commands)) {
    for (const row of payload.commands) {
      if (!isRecord(row)) continue;
      const name = ccCleanName(row.name);
      const text = ccCleanText(row.text);
      if (!name || !text || ccNameError(name) || seen.has(name)) continue;
      seen.add(name);
      commands.push({
        name,
        text,
        cooldownSeconds: ccCleanCooldown(row.cooldown_seconds, CC_DEFAULT_COMMAND_COOLDOWN),
        count: safeCount(row.count),
      });
      if (commands.length >= CC_MAX_COMMANDS) break;
    }
  }
  const responders: AutoResponderRow[] = [];
  const seenKeywords = new Set<string>();
  if (Array.isArray(payload.responders)) {
    for (const row of payload.responders) {
      if (!isRecord(row)) continue;
      const keyword = ccCleanKeyword(row.keyword);
      const text = ccCleanText(row.text);
      const key = keyword.toLowerCase();
      if (!keyword || !text || seenKeywords.has(key)) continue;
      seenKeywords.add(key);
      responders.push({
        keyword,
        text,
        cooldownSeconds: ccCleanCooldown(row.cooldown_seconds, CC_DEFAULT_RESPONDER_COOLDOWN),
        count: safeCount(row.count),
      });
      if (responders.length >= CC_MAX_RESPONDERS) break;
    }
  }
  return { commands, responders };
}

export function customCommandsPayload(settings: CustomCommandsSettings): Record<string, unknown> {
  return {
    commands: settings.commands.map((c) => ({
      name: c.name,
      text: c.text,
      cooldown_seconds: c.cooldownSeconds,
      count: c.count,
    })),
    responders: settings.responders.map((r) => ({
      keyword: r.keyword,
      text: r.text,
      cooldown_seconds: r.cooldownSeconds,
      count: r.count,
    })),
  };
}

// ---------------------------------------------------------------------
// Reaction roles (reaction_roles_service.py)
// ---------------------------------------------------------------------

export const RR_MAX_BINDINGS = 50;
export const RR_MAX_EMOJI_LENGTH = 64;

export type ReactionRoleBinding = {
  messageId: string;
  channelId: string;
  emoji: string;
  roleId: string;
  unique: boolean;
  lockRoleId: string;
};

function safeIdString(value: unknown): string {
  const text = clean(value);
  if (!/^\d+$/.test(text)) return "";
  return Number(text) > 0 ? text : "";
}

export function rrCleanEmoji(value: unknown): string {
  return clean(value).slice(0, RR_MAX_EMOJI_LENGTH);
}

export function rrEmojiKey(value: unknown): string {
  const text = clean(value);
  if (!text) return "";
  if (text.startsWith("<") && text.endsWith(">")) {
    let inner = text.slice(1, -1);
    if (inner.startsWith("a:")) inner = inner.slice(2);
    const idx = inner.lastIndexOf(":");
    if (idx > 0 && /^\d+$/.test(inner.slice(idx + 1))) return `custom:${inner.slice(idx + 1)}`;
    return text;
  }
  const idx = text.lastIndexOf(":");
  if (idx > 0 && /^\d+$/.test(text.slice(idx + 1)) && text.slice(0, idx)) {
    return `custom:${text.slice(idx + 1)}`;
  }
  return text;
}

export function parseReactionRoles(raw: unknown): ReactionRoleBinding[] {
  const rows = isRecord(raw) ? raw.bindings : raw;
  if (!Array.isArray(rows)) return [];
  const bindings: ReactionRoleBinding[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const messageId = safeIdString(row.message_id);
    const roleId = safeIdString(row.role_id);
    const emoji = rrCleanEmoji(row.emoji);
    if (!messageId || !roleId || !emoji) continue;
    const key = `${messageId}|${rrEmojiKey(emoji)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bindings.push({
      messageId,
      channelId: safeIdString(row.channel_id),
      emoji,
      roleId,
      unique: row.unique === true,
      lockRoleId: safeIdString(row.lock_role_id),
    });
    if (bindings.length >= RR_MAX_BINDINGS) break;
  }
  return bindings;
}

export function reactionRolesPayload(bindings: ReactionRoleBinding[]): Record<string, unknown> {
  return {
    bindings: bindings.map((b) => ({
      message_id: Number(b.messageId),
      channel_id: Number(b.channelId || 0),
      emoji: rrCleanEmoji(b.emoji),
      role_id: Number(b.roleId),
      unique: b.unique === true,
      lock_role_id: Number(b.lockRoleId || 0),
    })),
  };
}

/** The bot's message-link / bare-ID parse (parse_message_ref). */
export function rrParseMessageRef(value: unknown): { messageId: string; channelId: string } {
  const text = clean(value);
  if (!text) return { messageId: "", channelId: "" };
  const link = text.match(/discord(?:app)?\.com\/channels\/(\d{1,25})\/(\d{1,25})\/(\d{5,25})/);
  if (link) return { messageId: link[3], channelId: link[2] };
  const bare = text.match(/^(\d{15,25})$/);
  if (bare) return { messageId: bare[1], channelId: "" };
  return { messageId: "", channelId: "" };
}

// ---------------------------------------------------------------------
// Temp voice (temp_voice_service.py)
// ---------------------------------------------------------------------

export type TempVoiceChannel = {
  channelId: string;
  ownerId: string;
  name: string;
  userLimit: number;
  locked: boolean;
};

export type TempVoiceSettings = { hubChannelId: string; channels: TempVoiceChannel[] };

export function parseTempVoice(raw: unknown): TempVoiceSettings {
  const payload = isRecord(raw) ? raw : {};
  const channels: TempVoiceChannel[] = [];
  const seen = new Set<string>();
  if (Array.isArray(payload.channels)) {
    for (const row of payload.channels) {
      if (!isRecord(row)) continue;
      const channelId = safeIdString(row.channel_id);
      const ownerId = safeIdString(row.owner_id);
      if (!channelId || !ownerId || seen.has(channelId)) continue;
      seen.add(channelId);
      const limit = Number(row.user_limit);
      channels.push({
        channelId,
        ownerId,
        name: String(row.name ?? "").split(/\s+/).join(" ").slice(0, 100).trim(),
        userLimit: Number.isFinite(limit) ? Math.max(0, Math.min(99, Math.trunc(limit))) : 0,
        locked: row.locked === true,
      });
      if (channels.length >= 50) break;
    }
  }
  return { hubChannelId: safeIdString(payload.hub_channel_id), channels };
}

export function tempVoicePayload(settings: TempVoiceSettings): Record<string, unknown> {
  return {
    hub_channel_id: Number(settings.hubChannelId || 0),
    channels: settings.channels.map((c) => ({
      channel_id: Number(c.channelId),
      owner_id: Number(c.ownerId),
      name: c.name,
      user_limit: c.userLimit,
      locked: c.locked,
    })),
  };
}

// ---------------------------------------------------------------------
// Welcome flow + cards, goodbye cards (flat guild-config keys)
// ---------------------------------------------------------------------

export const WELCOME_DEFAULT_TITLE = "👋 Welcome to {server_name}!";
export const WELCOME_DEFAULT_BODY =
  "Thanks for joining **{server_name}**. Your access may be limited until you verify.\n\n" +
  "**Start here:**\n1. Read {rules}\n2. Click **Verify** in {verify}\n3. Need help? Open a ticket in {support}\n\n" +
  "Once verified, the full server opens up.";

export const CARD_THEMES = [
  { key: "420_lobby", label: "420 Lobby" },
  { key: "cyber_neon", label: "Cyber Neon" },
  { key: "premium_gold", label: "Premium Gold" },
  { key: "community_glow", label: "Community Glow" },
  { key: "esports", label: "Esports" },
  { key: "minimal_glass", label: "Minimal Glass" },
] as const;

export const CARD_FONT_STYLES = [
  { key: "neon", label: "Neon Display" },
  { key: "tech", label: "Tech Circuit" },
  { key: "bold", label: "Heavy Impact" },
  { key: "clean", label: "Clean Modern" },
  { key: "chrome", label: "Chrome Luxe" },
  { key: "outline", label: "Hollow Outline" },
  { key: "arcade", label: "Arcade Pixel" },
  { key: "street", label: "Street Slant" },
  { key: "future", label: "Future Wide" },
  { key: "soft", label: "Soft Luxe" },
  { key: "stencil", label: "Combat Stencil" },
  { key: "varsity", label: "Varsity Badge" },
  { key: "blackletter", label: "Midnight Gothic" },
  { key: "prism", label: "Prism Glow" },
  { key: "terminal", label: "Terminal Code" },
  { key: "retro", label: "Retro Wave" },
  { key: "custom", label: "Custom font (uploaded in Discord)" },
] as const;

export const CARD_COLOR_MODES = [
  { key: "auto", label: "Smart Auto" },
  { key: "profile", label: "Member Profile" },
  { key: "card", label: "Card Background" },
  { key: "theme", label: "Selected Theme" },
  { key: "custom", label: "Custom Colors" },
] as const;

export const CARD_SHUFFLE_MODES = [
  { key: "off", label: "Off — same look every time" },
  { key: "fonts", label: "Shuffle fonts" },
  { key: "themes", label: "Shuffle themes" },
  { key: "fonts_themes", label: "Shuffle fonts + themes" },
  { key: "everything", label: "Shuffle everything (incl. colors)" },
] as const;

export type CardStyle = {
  theme: string;
  fontStyle: string;
  colorMode: string;
  customPrimary: string;
  customSecondary: string;
  shuffleMode: string;
};

export type GreetingSettings = {
  enabled: boolean;
  title: string;
  body: string;
  usesDefaultTitle: boolean;
  usesDefaultBody: boolean;
};

export type WelcomeSettings = {
  channelId: string;
  messageTitle: string;
  messageBody: string;
  usesDefaultTitle: boolean;
  usesDefaultBody: boolean;
  cardEnabled: boolean;
  card: CardStyle;
  cardHasCustomBackground: boolean;
  cardHasCustomFont: boolean;
  joinGreeting: GreetingSettings & { channelId: string; channelIsOwn: boolean };
  leaveGreeting: GreetingSettings;
};

// Join/leave announcements (welcome_event_services.py): a separate
// per-event greeting, distinct from the persistent start-here post.
export const JOIN_DEFAULT_TITLE = "Welcome, {username}!";
export const JOIN_DEFAULT_BODY =
  "{random_welcome_line}\n\nStart here: {rules_channel} • Verify: {verify_channel} • Help: {support_channel}";
export const LEAVE_DEFAULT_TITLE = "{username} left";
export const LEAVE_DEFAULT_BODY = "Members now: {member_count}.";

export type ExitCardSettings = {
  enabled: boolean;
  enabledIsExplicit: boolean;
  card: CardStyle;
  inherits: { theme: boolean; fontStyle: boolean; colorMode: boolean; shuffleMode: boolean };
};

function cfgBool(config: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = config[key];
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on", "enabled"].includes(text)) return true;
  if (["0", "false", "no", "n", "off"].includes(text)) return false;
  return fallback;
}

function cfgText(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  return value === null || value === undefined ? "" : String(value).trim();
}

function pickEnum(value: string, options: readonly { key: string }[], fallback: string): string {
  const key = value.trim().toLowerCase().replace(/-/g, "_").replace(/ /g, "_");
  return options.some((o) => o.key === key) ? key : fallback;
}

function cardStyleFrom(
  config: Record<string, unknown>,
  prefix: "welcome_card" | "exit_card",
  base?: CardStyle
): CardStyle {
  const themeRaw = cfgText(config, `${prefix}_theme`);
  const fontRaw = cfgText(config, `${prefix}_font_style`);
  const modeRaw = cfgText(config, `${prefix}_color_mode`);
  const shuffleRaw = cfgText(config, `${prefix}_shuffle_mode`);
  return {
    theme: themeRaw ? pickEnum(themeRaw, CARD_THEMES, "cyber_neon") : base?.theme ?? "cyber_neon",
    fontStyle: fontRaw ? pickEnum(fontRaw, CARD_FONT_STYLES, "neon") : base?.fontStyle ?? "neon",
    colorMode: modeRaw ? pickEnum(modeRaw, CARD_COLOR_MODES, "auto") : base?.colorMode ?? "auto",
    customPrimary: cfgText(config, `${prefix}_custom_primary`) || base?.customPrimary || "",
    customSecondary: cfgText(config, `${prefix}_custom_secondary`) || base?.customSecondary || "",
    shuffleMode: shuffleRaw ? pickEnum(shuffleRaw, CARD_SHUFFLE_MODES, "off") : base?.shuffleMode ?? "off",
  };
}

const LEGACY_EXIT_CHANNEL_KEYS = [
  "goodbye_channel_id",
  "welcome_exit_channel_id",
  "welcome_exit_log_channel_id",
  "leave_channel_id",
  "join_leave_log_channel_id",
  "join_leave_channel_id",
  "member_join_leave_log_channel_id",
  "member_lifecycle_log_channel_id",
  "member_log_channel_id",
  "member_logs_channel_id",
  "leave_log_channel_id",
  "join_exit_log_channel_id",
  "joinleave_channel_id",
  "welcome_leave_channel_id",
];

export function welcomeFromConfig(config: Record<string, unknown>): WelcomeSettings {
  const title = cfgText(config, "welcome_message_title") || cfgText(config, "welcome_title");
  const body = cfgText(config, "welcome_message_body") || cfgText(config, "welcome_body");
  const joinTitle = cfgText(config, "welcome_join_title");
  const joinBody = cfgText(config, "welcome_join_body");
  const leaveTitle = cfgText(config, "welcome_leave_title");
  const leaveBody = cfgText(config, "welcome_leave_body");
  const joinChannelOwn = safeIdString(config.join_welcome_channel_id);
  return {
    channelId: safeIdString(config.welcome_channel_id) || safeIdString(config.start_channel_id),
    messageTitle: title || WELCOME_DEFAULT_TITLE,
    messageBody: body || WELCOME_DEFAULT_BODY,
    usesDefaultTitle: !title,
    usesDefaultBody: !body,
    cardEnabled: cfgBool(config, "welcome_card_enabled", false),
    card: cardStyleFrom(config, "welcome_card"),
    cardHasCustomBackground: Boolean(cfgText(config, "welcome_card_background_b64")),
    cardHasCustomFont: Boolean(cfgText(config, "welcome_card_custom_font_b64")),
    joinGreeting: {
      enabled: cfgBool(config, "welcome_join_enabled", false) || cfgBool(config, "join_welcome_enabled", false),
      channelId: joinChannelOwn || safeIdString(config.welcome_channel_id) || safeIdString(config.start_channel_id),
      channelIsOwn: Boolean(joinChannelOwn),
      title: joinTitle || JOIN_DEFAULT_TITLE,
      body: joinBody || JOIN_DEFAULT_BODY,
      usesDefaultTitle: !joinTitle,
      usesDefaultBody: !joinBody,
    },
    leaveGreeting: {
      enabled:
        cfgBool(config, "welcome_leave_enabled", false) ||
        cfgBool(config, "goodbye_enabled", false) ||
        cfgBool(config, "leave_message_enabled", false),
      title: leaveTitle || LEAVE_DEFAULT_TITLE,
      body: leaveBody || LEAVE_DEFAULT_BODY,
      usesDefaultTitle: !leaveTitle,
      usesDefaultBody: !leaveBody,
    },
  };
}

export function exitCardFromConfig(config: Record<string, unknown>): ExitCardSettings {
  const welcome = cardStyleFrom(config, "welcome_card");
  const explicit = config.exit_card_enabled;
  let enabled: boolean;
  let enabledIsExplicit = explicit !== null && explicit !== undefined;
  if (enabledIsExplicit) {
    enabled = cfgBool(config, "exit_card_enabled", false);
  } else {
    let sawLegacyToggle = false;
    let legacyOn = false;
    for (const key of ["welcome_leave_enabled", "goodbye_enabled", "leave_message_enabled"]) {
      if (config[key] === null || config[key] === undefined) continue;
      sawLegacyToggle = true;
      if (cfgBool(config, key, false)) legacyOn = true;
    }
    if (sawLegacyToggle) enabled = legacyOn;
    else enabled = LEGACY_EXIT_CHANNEL_KEYS.some((key) => safeIdString(config[key]) !== "");
  }
  return {
    enabled,
    enabledIsExplicit,
    card: cardStyleFrom(config, "exit_card", welcome),
    inherits: {
      theme: !cfgText(config, "exit_card_theme"),
      fontStyle: !cfgText(config, "exit_card_font_style"),
      colorMode: !cfgText(config, "exit_card_color_mode"),
      shuffleMode: !cfgText(config, "exit_card_shuffle_mode"),
    },
  };
}

// ---------------------------------------------------------------------
// Ticket transcripts (ticket_transcripts_service.py)
// ---------------------------------------------------------------------

export type TranscriptSettings = { enabled: boolean; channelId: string };

export function transcriptsFromConfig(config: Record<string, unknown>): TranscriptSettings {
  const payload = isRecord(config.ticket_transcripts_v1) ? config.ticket_transcripts_v1 : {};
  return {
    enabled: cfgBool(payload, "enabled", false),
    channelId: safeIdString(config.transcripts_channel_id),
  };
}

// ---------------------------------------------------------------------
// Embed Studio library summary (embed_studio_core.parse_library)
// ---------------------------------------------------------------------

export type EmbedLibrarySection = { key: string; label: string; count: number; names: string[] };
export type EmbedLibrarySummary = { revision: number; sections: EmbedLibrarySection[]; total: number };

const EMBED_SECTIONS: { key: string; label: string }[] = [
  { key: "drafts", label: "Drafts" },
  { key: "templates", label: "Templates" },
  { key: "themes", label: "Themes" },
  { key: "media", label: "Media" },
  { key: "published", label: "Published (recent)" },
];

export function embedLibraryFromConfig(config: Record<string, unknown>): EmbedLibrarySummary {
  const raw = isRecord(config.embed_studio_v1) ? config.embed_studio_v1 : {};
  const sections = EMBED_SECTIONS.map(({ key, label }) => {
    const bucket = isRecord(raw[key]) ? (raw[key] as Record<string, unknown>) : {};
    const names = Object.entries(bucket)
      .map(([id, item]) => {
        if (isRecord(item)) {
          const named = clean(item.name) || clean(item.title);
          if (named) return named;
          // Drafts are keyed by the owning staff member's Discord ID
          // and carry their title inside the project (message text
          // first, else the first embed's title) — show that instead
          // of the raw ID. (The full library lives behind the bot's
          // storage helpers; this config read is only the summary.
          // The editor page reads the real library through the bot.)
          const project = item.project as Record<string, unknown> | undefined;
          if (isRecord(project)) {
            const content = clean(project.content).split("\n")[0];
            if (content) return content.slice(0, 80);
            const embeds = Array.isArray(project.embeds) ? project.embeds : [];
            const first = isRecord(embeds[0]) ? clean(embeds[0].title) : "";
            if (first) return first.slice(0, 80);
          }
        }
        return id;
      })
      .slice(0, 12);
    return { key, label, count: Object.keys(bucket).length, names };
  });
  return {
    revision: Number.isFinite(Number(raw.revision)) ? Math.trunc(Number(raw.revision)) : 0,
    sections,
    total: sections.reduce((sum, s) => sum + s.count, 0),
  };
}

// ---------------------------------------------------------------------
// Whole-page snapshot
// ---------------------------------------------------------------------

export type ContentSnapshot = {
  configFound: boolean;
  welcome: WelcomeSettings;
  exitCard: ExitCardSettings;
  customCommands: CustomCommandsSettings;
  reactionRoles: ReactionRoleBinding[];
  tempVoice: TempVoiceSettings;
  transcripts: TranscriptSettings;
  embedLibrary: EmbedLibrarySummary;
};

export function contentSnapshotFromConfig(config: Record<string, unknown>, found: boolean): ContentSnapshot {
  return {
    configFound: found,
    welcome: welcomeFromConfig(config),
    exitCard: exitCardFromConfig(config),
    customCommands: parseCustomCommands(config.custom_commands_v1),
    reactionRoles: parseReactionRoles(config.reaction_roles_v1),
    tempVoice: parseTempVoice(config.temp_voice_v1),
    transcripts: transcriptsFromConfig(config),
    embedLibrary: embedLibraryFromConfig(config),
  };
}

export function deepEqualJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
