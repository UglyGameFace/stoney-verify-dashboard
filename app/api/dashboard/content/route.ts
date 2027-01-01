import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { patchGuildConfig, readGuildConfig } from "@/lib/guildConfig";
import {
  CARD_COLOR_MODES,
  CARD_FONT_STYLES,
  CARD_SHUFFLE_MODES,
  CARD_THEMES,
  CC_MAX_COMMANDS,
  CC_MAX_RESPONDERS,
  RR_MAX_BINDINGS,
  ccCleanCooldown,
  ccCleanKeyword,
  ccCleanName,
  ccCleanText,
  ccNameError,
  ccUnknownVariables,
  contentSnapshotFromConfig,
  customCommandsPayload,
  deepEqualJson,
  reactionRolesPayload,
  rrCleanEmoji,
  rrEmojiKey,
  rrParseMessageRef,
  tempVoicePayload,
  type ContentSnapshot,
} from "@/lib/contentLive";
import { listGuildLevelingChannels, listGuildLevelingRoles } from "@/lib/levelingOptions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Design & Content (revamp Slice 9).
//
// Every system on this page stores its settings in the canonical
// guild config — the same store Protection writes — so reads and
// writes go through lib/guildConfig.ts (the bot's own merge on read,
// its own atomic patch RPC on write). No bot-command queue is needed:
// the bot reads the merged config itself. A save is only reported
// after the route RE-READS the config and the parsed read-back
// matches what was asked for; a mismatch returns the values the bot
// actually has, never a false "Saved".
//
// Soundboard sounds are NOT here: they are Discord-native server
// sounds (no bot storage at all) and live in
// app/api/dashboard/soundboard/route.ts.

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function digitId(value: unknown): string {
  const text = clean(value);
  return /^\d+$/.test(text) && Number(text) > 0 ? text : "";
}

async function loadSnapshot(guildId: string): Promise<ContentSnapshot> {
  const { config, found } = await readGuildConfig(guildId);
  return contentSnapshotFromConfig(config, found);
}

function mismatchJson(
  session: DashboardAuthSession,
  fields: string[],
  snapshot: ContentSnapshot
) {
  return dashboardAuthJson(
    {
      ok: false,
      error: `The save did not stick for: ${fields.join(", ") || "unknown fields"}. The values shown now are what the bot actually has.`,
      error_code: "readback_mismatch",
      mismatches: fields,
      snapshot,
    },
    409,
    session
  );
}

export async function GET() {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);
    if (!guildId) {
      return dashboardAuthJson(
        { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
        409,
        session
      );
    }
    const [snapshot, channels, roles] = await Promise.all([
      loadSnapshot(guildId),
      listGuildLevelingChannels(guildId),
      listGuildLevelingRoles(guildId),
    ]);
    return dashboardAuthJson({ ok: true, guildId, snapshot, channels, roles }, 200, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}

// ---------------------------------------------------------------------
// POST sections. Each handler patches the config, re-reads it, and
// verifies the parsed read-back before claiming success.
// ---------------------------------------------------------------------

async function saveAndVerify(
  session: DashboardAuthSession,
  guildId: string,
  patch: Record<string, unknown>,
  verify: (snapshot: ContentSnapshot) => string[]
) {
  const saved = await patchGuildConfig(guildId, patch);
  if (!saved.ok) {
    return dashboardAuthJson(
      { ok: false, error: saved.error || "The save failed.", error_code: "save_failed" },
      502,
      session
    );
  }
  const snapshot = await loadSnapshot(guildId);
  const mismatches = verify(snapshot);
  if (mismatches.length) return mismatchJson(session, mismatches, snapshot);
  return dashboardAuthJson({ ok: true, guildId, verified: true, snapshot }, 200, session);
}

function enumValue(value: unknown, options: readonly { key: string }[]): string | null {
  const key = clean(value).toLowerCase().replace(/-/g, "_").replace(/ /g, "_");
  return options.some((o) => o.key === key) ? key : null;
}

function hexColor(value: unknown): string | null {
  const text = clean(value);
  if (!text) return "";
  const raw = text.replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw.split("").map((c) => c + c).join("").toUpperCase()}`;
  }
  return null;
}

async function postWelcome(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const channelId = digitId(body.channel_id);
  const title = clean(body.title).slice(0, 256);
  const bodyText = String(body.body ?? "").trim().slice(0, 4000);
  if (!title) {
    return dashboardAuthJson({ ok: false, error: "The welcome title can't be empty.", error_code: "bad_title" }, 400, session);
  }
  if (!bodyText) {
    return dashboardAuthJson({ ok: false, error: "The welcome message can't be empty.", error_code: "bad_body" }, 400, session);
  }
  const patch: Record<string, unknown> = {
    welcome_channel_id: channelId ? Number(channelId) : 0,
    welcome_message_title: title,
    welcome_message_body: bodyText,
  };
  return saveAndVerify(session, guildId, patch, (snapshot) => {
    const bad: string[] = [];
    if (snapshot.welcome.channelId !== channelId) bad.push("welcome channel");
    if (snapshot.welcome.messageTitle !== title || snapshot.welcome.usesDefaultTitle) bad.push("welcome title");
    if (snapshot.welcome.messageBody !== bodyText || snapshot.welcome.usesDefaultBody) bad.push("welcome message");
    return bad;
  });
}

async function postGreetings(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const joinEnabled = body.join_enabled === true;
  const leaveEnabled = body.leave_enabled === true;
  const joinChannelId = digitId(body.join_channel_id);
  const joinTitle = clean(body.join_title).slice(0, 256);
  const joinBody = String(body.join_body ?? "").trim().slice(0, 2000);
  const leaveTitle = clean(body.leave_title).slice(0, 256);
  const leaveBody = String(body.leave_body ?? "").trim().slice(0, 2000);
  if (!joinTitle || !leaveTitle) {
    return dashboardAuthJson({ ok: false, error: "Greeting titles can't be empty.", error_code: "bad_title" }, 400, session);
  }
  if (!joinBody || !leaveBody) {
    return dashboardAuthJson({ ok: false, error: "Greeting messages can't be empty.", error_code: "bad_body" }, 400, session);
  }
  // Mirror the bot's own saver (welcome_event_services): the enabled
  // flags are written under every alias key the bot reads, and the
  // join channel is stored as a string.
  const patch: Record<string, unknown> = {
    welcome_join_enabled: joinEnabled,
    join_welcome_enabled: joinEnabled,
    join_welcome_channel_id: joinChannelId || "0",
    welcome_join_title: joinTitle,
    welcome_join_body: joinBody,
    welcome_leave_enabled: leaveEnabled,
    goodbye_enabled: leaveEnabled,
    leave_message_enabled: leaveEnabled,
    welcome_leave_title: leaveTitle,
    welcome_leave_body: leaveBody,
  };
  return saveAndVerify(session, guildId, patch, (snapshot) => {
    const bad: string[] = [];
    const w = snapshot.welcome;
    if (w.joinGreeting.enabled !== joinEnabled) bad.push("join greeting on/off");
    // No own join channel means "use the welcome channel" — the
    // snapshot reports that fallback as the effective channel.
    const expectedJoinChannel = joinChannelId || w.channelId;
    if (w.joinGreeting.channelId !== expectedJoinChannel) bad.push("join greeting channel");
    if (w.joinGreeting.title !== joinTitle || w.joinGreeting.usesDefaultTitle) bad.push("join greeting title");
    if (w.joinGreeting.body !== joinBody || w.joinGreeting.usesDefaultBody) bad.push("join greeting message");
    if (w.leaveGreeting.enabled !== leaveEnabled) bad.push("leave greeting on/off");
    if (w.leaveGreeting.title !== leaveTitle || w.leaveGreeting.usesDefaultTitle) bad.push("leave greeting title");
    if (w.leaveGreeting.body !== leaveBody || w.leaveGreeting.usesDefaultBody) bad.push("leave greeting message");
    return bad;
  });
}

async function postCards(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const patch: Record<string, unknown> = {};
  const expected: { label: string; read: (s: ContentSnapshot) => string; want: string }[] = [];

  if (typeof body.welcome_enabled === "boolean") {
    patch.welcome_card_enabled = body.welcome_enabled;
    expected.push({
      label: "welcome cards on/off",
      read: (s) => String(s.welcome.cardEnabled),
      want: String(body.welcome_enabled),
    });
  }
  if (typeof body.exit_enabled === "boolean") {
    patch.exit_card_enabled = body.exit_enabled;
    expected.push({
      label: "goodbye cards on/off",
      read: (s) => String(s.exitCard.enabled),
      want: String(body.exit_enabled),
    });
  }

  const styleFields: {
    bodyKey: string;
    patchKey: string;
    options: readonly { key: string }[];
    label: string;
    read: (s: ContentSnapshot) => string;
  }[] = [
    { bodyKey: "welcome_theme", patchKey: "welcome_card_theme", options: CARD_THEMES, label: "welcome card theme", read: (s) => s.welcome.card.theme },
    { bodyKey: "welcome_font_style", patchKey: "welcome_card_font_style", options: CARD_FONT_STYLES, label: "welcome card font", read: (s) => s.welcome.card.fontStyle },
    { bodyKey: "welcome_color_mode", patchKey: "welcome_card_color_mode", options: CARD_COLOR_MODES, label: "welcome card colors", read: (s) => s.welcome.card.colorMode },
    { bodyKey: "welcome_shuffle_mode", patchKey: "welcome_card_shuffle_mode", options: CARD_SHUFFLE_MODES, label: "welcome card shuffle", read: (s) => s.welcome.card.shuffleMode },
    { bodyKey: "exit_theme", patchKey: "exit_card_theme", options: CARD_THEMES, label: "goodbye card theme", read: (s) => s.exitCard.card.theme },
    { bodyKey: "exit_font_style", patchKey: "exit_card_font_style", options: CARD_FONT_STYLES, label: "goodbye card font", read: (s) => s.exitCard.card.fontStyle },
    { bodyKey: "exit_color_mode", patchKey: "exit_card_color_mode", options: CARD_COLOR_MODES, label: "goodbye card colors", read: (s) => s.exitCard.card.colorMode },
    { bodyKey: "exit_shuffle_mode", patchKey: "exit_card_shuffle_mode", options: CARD_SHUFFLE_MODES, label: "goodbye card shuffle", read: (s) => s.exitCard.card.shuffleMode },
  ];
  for (const field of styleFields) {
    if (!(field.bodyKey in body)) continue;
    const value = enumValue(body[field.bodyKey], field.options);
    if (value === null) {
      return dashboardAuthJson(
        { ok: false, error: `That ${field.label} choice isn't one the bot knows.`, error_code: "bad_enum" },
        400,
        session
      );
    }
    patch[field.patchKey] = value;
    expected.push({ label: field.label, read: field.read, want: value });
  }

  const colorFields: { bodyKey: string; patchKey: string; label: string; read: (s: ContentSnapshot) => string }[] = [
    { bodyKey: "welcome_custom_primary", patchKey: "welcome_card_custom_primary", label: "welcome custom color 1", read: (s) => s.welcome.card.customPrimary },
    { bodyKey: "welcome_custom_secondary", patchKey: "welcome_card_custom_secondary", label: "welcome custom color 2", read: (s) => s.welcome.card.customSecondary },
    { bodyKey: "exit_custom_primary", patchKey: "exit_card_custom_primary", label: "goodbye custom color 1", read: (s) => s.exitCard.card.customPrimary },
    { bodyKey: "exit_custom_secondary", patchKey: "exit_card_custom_secondary", label: "goodbye custom color 2", read: (s) => s.exitCard.card.customSecondary },
  ];
  for (const field of colorFields) {
    if (!(field.bodyKey in body)) continue;
    const value = hexColor(body[field.bodyKey]);
    if (value === null) {
      return dashboardAuthJson(
        { ok: false, error: `That ${field.label} isn't a hex color like #22DCFF.`, error_code: "bad_color" },
        400,
        session
      );
    }
    patch[field.patchKey] = value;
    expected.push({ label: field.label, read: field.read, want: value });
  }

  if (!Object.keys(patch).length) {
    return dashboardAuthJson({ ok: false, error: "No valid card changes were sent.", error_code: "empty_patch" }, 400, session);
  }
  const norm = (v: string) => v.replace(/^#/, "").toUpperCase();
  return saveAndVerify(session, guildId, patch, (snapshot) =>
    expected.filter((e) => norm(e.read(snapshot)) !== norm(e.want)).map((e) => e.label)
  );
}

async function postCustomCommands(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const current = await loadSnapshot(guildId);
  const countByName = new Map(current.customCommands.commands.map((c) => [c.name, c.count]));
  const countByKeyword = new Map(current.customCommands.responders.map((r) => [r.keyword.toLowerCase(), r.count]));

  const rawCommands = Array.isArray(body.commands) ? body.commands : [];
  const rawResponders = Array.isArray(body.responders) ? body.responders : [];
  if (rawCommands.length > CC_MAX_COMMANDS) {
    return dashboardAuthJson({ ok: false, error: `A server can have at most ${CC_MAX_COMMANDS} custom commands.`, error_code: "cap" }, 400, session);
  }
  if (rawResponders.length > CC_MAX_RESPONDERS) {
    return dashboardAuthJson({ ok: false, error: `A server can have at most ${CC_MAX_RESPONDERS} autoresponders.`, error_code: "cap" }, 400, session);
  }

  const commands = [];
  const seenNames = new Set<string>();
  for (const row of rawCommands) {
    if (!isRecord(row)) continue;
    const name = ccCleanName(row.name);
    const nameError = ccNameError(name);
    if (nameError) {
      return dashboardAuthJson({ ok: false, error: nameError, error_code: "bad_name" }, 400, session);
    }
    if (seenNames.has(name)) {
      return dashboardAuthJson({ ok: false, error: `Two commands are named !${name}. Names must be unique.`, error_code: "duplicate" }, 400, session);
    }
    seenNames.add(name);
    const text = ccCleanText(row.text);
    if (!text) {
      return dashboardAuthJson({ ok: false, error: `!${name} needs a reply text.`, error_code: "bad_text" }, 400, session);
    }
    const unknown = ccUnknownVariables(text);
    if (unknown.length) {
      return dashboardAuthJson(
        { ok: false, error: `!${name} uses {${unknown[0]}} — the only variables are {user}, {server} and {count}.`, error_code: "bad_variable" },
        400,
        session
      );
    }
    commands.push({
      name,
      text,
      cooldownSeconds: ccCleanCooldown(row.cooldown_seconds, 10),
      count: countByName.get(name) ?? 0,
    });
  }

  const responders = [];
  const seenKeywords = new Set<string>();
  for (const row of rawResponders) {
    if (!isRecord(row)) continue;
    const keyword = ccCleanKeyword(row.keyword);
    if (!keyword) {
      return dashboardAuthJson({ ok: false, error: "An autoresponder needs a keyword or phrase.", error_code: "bad_keyword" }, 400, session);
    }
    const key = keyword.toLowerCase();
    if (seenKeywords.has(key)) {
      return dashboardAuthJson({ ok: false, error: `Two autoresponders use "${keyword}". Keywords must be unique.`, error_code: "duplicate" }, 400, session);
    }
    seenKeywords.add(key);
    const text = ccCleanText(row.text);
    if (!text) {
      return dashboardAuthJson({ ok: false, error: `The "${keyword}" autoresponder needs a reply text.`, error_code: "bad_text" }, 400, session);
    }
    const unknown = ccUnknownVariables(text);
    if (unknown.length) {
      return dashboardAuthJson(
        { ok: false, error: `The "${keyword}" autoresponder uses {${unknown[0]}} — the only variables are {user}, {server} and {count}.`, error_code: "bad_variable" },
        400,
        session
      );
    }
    responders.push({
      keyword,
      text,
      cooldownSeconds: ccCleanCooldown(row.cooldown_seconds, 60),
      count: countByKeyword.get(key) ?? 0,
    });
  }

  const settings = { commands, responders };
  const payload = customCommandsPayload(settings);
  return saveAndVerify(session, guildId, { custom_commands_v1: payload }, (snapshot) => {
    const readBack = customCommandsPayload(snapshot.customCommands);
    return deepEqualJson(readBack, payload) ? [] : ["custom commands / autoresponders"];
  });
}

async function postReactionRoles(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const rawBindings = Array.isArray(body.bindings) ? body.bindings : [];
  if (rawBindings.length > RR_MAX_BINDINGS) {
    return dashboardAuthJson({ ok: false, error: `A server can have at most ${RR_MAX_BINDINGS} reaction-role bindings.`, error_code: "cap" }, 400, session);
  }
  const bindings = [];
  for (const row of rawBindings) {
    if (!isRecord(row)) continue;
    let messageId = digitId(row.message_id);
    let channelId = digitId(row.channel_id);
    if (!messageId && typeof row.message_ref === "string") {
      const parsed = rrParseMessageRef(row.message_ref);
      messageId = parsed.messageId;
      if (!channelId) channelId = parsed.channelId;
    }
    const emoji = rrCleanEmoji(row.emoji);
    const roleId = digitId(row.role_id);
    if (!messageId) {
      return dashboardAuthJson({ ok: false, error: "A binding needs a real message — paste its message link or ID.", error_code: "bad_message" }, 400, session);
    }
    if (!emoji) {
      return dashboardAuthJson({ ok: false, error: "A binding needs an emoji.", error_code: "bad_emoji" }, 400, session);
    }
    if (!roleId) {
      return dashboardAuthJson({ ok: false, error: "A binding needs a role to grant.", error_code: "bad_role" }, 400, session);
    }
    bindings.push({
      messageId,
      channelId,
      emoji,
      roleId,
      unique: row.unique === true,
      lockRoleId: digitId(row.lock_role_id),
    });
  }
  // Mirror the bot's add_binding message-level rule: unique / lock are
  // one setting per message, restated across all of its bindings.
  const byMessage = new Map<string, { unique: boolean; lockRoleId: string; channelId: string }>();
  for (const b of bindings) {
    const prior = byMessage.get(b.messageId);
    byMessage.set(b.messageId, {
      unique: b.unique,
      lockRoleId: b.lockRoleId,
      channelId: prior?.channelId || b.channelId,
    });
  }
  for (const b of bindings) {
    const shared = byMessage.get(b.messageId);
    if (shared) {
      b.unique = shared.unique;
      b.lockRoleId = shared.lockRoleId;
      if (!b.channelId) b.channelId = shared.channelId;
    }
  }
  const seen = new Set<string>();
  for (const b of bindings) {
    const key = `${b.messageId}|${rrEmojiKey(b.emoji)}`;
    if (seen.has(key)) {
      return dashboardAuthJson(
        { ok: false, error: "Two bindings use the same emoji on the same message — one emoji can only grant one role per message.", error_code: "duplicate" },
        400,
        session
      );
    }
    seen.add(key);
  }
  const payload = reactionRolesPayload(bindings);
  return saveAndVerify(session, guildId, { reaction_roles_v1: payload }, (snapshot) => {
    const readBack = reactionRolesPayload(snapshot.reactionRoles);
    return deepEqualJson(readBack, payload) ? [] : ["reaction roles"];
  });
}

async function postTempVoice(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const current = await loadSnapshot(guildId);
  const hubChannelId = digitId(body.hub_channel_id);
  const next = { hubChannelId, channels: current.tempVoice.channels };
  const payload = tempVoicePayload(next);
  return saveAndVerify(session, guildId, { temp_voice_v1: payload }, (snapshot) => {
    const readBack = tempVoicePayload(snapshot.tempVoice);
    return deepEqualJson(readBack, payload) ? [] : ["temp voice hub"];
  });
}

async function postTranscripts(session: DashboardAuthSession, guildId: string, body: Record<string, unknown>) {
  const enabled = body.enabled === true;
  const channelId = digitId(body.channel_id);
  const patch: Record<string, unknown> = {
    ticket_transcripts_v1: { enabled },
    transcripts_channel_id: channelId ? Number(channelId) : 0,
  };
  return saveAndVerify(session, guildId, patch, (snapshot) => {
    const bad: string[] = [];
    if (snapshot.transcripts.enabled !== enabled) bad.push("transcripts on/off");
    if (snapshot.transcripts.channelId !== channelId) bad.push("transcript log channel");
    return bad;
  });
}

export async function POST(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);
    if (!guildId) {
      return dashboardAuthJson(
        { ok: false, error: "Select a server first.", error_code: "selected_server_required" },
        409,
        session
      );
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const section = clean(body.section);
    if (section === "welcome") return postWelcome(session, guildId, body);
    if (section === "greetings") return postGreetings(session, guildId, body);
    if (section === "cards") return postCards(session, guildId, body);
    if (section === "custom_commands") return postCustomCommands(session, guildId, body);
    if (section === "reaction_roles") return postReactionRoles(session, guildId, body);
    if (section === "temp_voice") return postTempVoice(session, guildId, body);
    if (section === "transcripts") return postTranscripts(session, guildId, body);
    return dashboardAuthJson({ ok: false, error: "Unknown content section.", error_code: "bad_section" }, 400, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
