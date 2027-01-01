import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { discordBotFetch } from "@/lib/discord-api";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Soundboard clips (revamp Slice 9).
//
// SOUNDBOARD VERDICT (evidence: bot docs/SOUNDBOARD_STUDIO.md +
// stoney_verify/soundboard_audio.py): server sounds are DISCORD-NATIVE
// Soundboard sounds. The bot keeps NO clip storage and NO audio
// database — upload review state (source bytes, trim points) lives
// only inside the member's ephemeral Discord interaction and is
// discarded on publish/timeout. Published sounds live in Discord
// itself, so this route talks to Discord's API with the bot token —
// the same API the bot's Soundboard Studio uses:
//
//   GET    /guilds/{id}/soundboard-sounds            (list)
//   POST   /guilds/{id}/soundboard-sounds            (upload new clip)
//   PATCH  /guilds/{id}/soundboard-sounds/{sound_id} (name/emoji/volume)
//   DELETE /guilds/{id}/soundboard-sounds/{sound_id} (delete)
//   GET    cdn.discordapp.com/soundboard-sounds/{id} (the audio itself)
//
// CORRECTED 2027-01-01 (the original verdict above was wrong, and the
// page text built on it has been fixed): Discord DOES serve the audio
// — every sound is retrievable as MP3/Ogg from
// https://cdn.discordapp.com/soundboard-sounds/{sound_id} (verified
// live against this server's own clips: real Ogg/Opus bytes, no auth),
// so the page has a play button per clip. Discord also exposes
// POST /guilds/{id}/soundboard-sounds (base64 data URI, max 512 KB,
// max 5.2 s, CREATE_GUILD_EXPRESSIONS), so uploading a ready-made
// clip works here too. What still lives elsewhere is TRIMMING a
// longer recording: that needs the original source bytes in an
// editor, which is the Discord upload review / the bot's Soundboard
// Studio flow (listen → trim steppers + 5.0/5.1/5.2s presets →
// re-listen → publish, live since Dec 31).
//
// Every mutation is verified by re-listing and comparing before the
// route reports success.

export type SoundboardSound = {
  id: string;
  name: string;
  emojiId: string;
  emojiName: string;
  volume: number;
  available: boolean;
  custom: boolean;
  /** Playable audio, served by Discord's own CDN per sound id. */
  audioUrl: string;
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function mapSound(raw: Record<string, unknown>): SoundboardSound | null {
  const id = clean(raw.sound_id);
  if (!id) return null;
  const volume = Number(raw.volume);
  return {
    id,
    name: clean(raw.name),
    emojiId: clean(raw.emoji_id),
    emojiName: clean(raw.emoji_name),
    volume: Number.isFinite(volume) ? volume : 1,
    available: raw.available !== false,
    // Default Discord sounds carry no guild_id and no uploading user;
    // guild (custom) sounds carry one or both.
    custom: Boolean(clean(raw.guild_id)) || isRecord(raw.user) || Boolean(clean(raw.user_id)),
    audioUrl: `https://cdn.discordapp.com/soundboard-sounds/${id}`,
  };
}

// Custom-sound slots scale with the server's boost level (Discord's
// published caps). The cap is always read from the guild's live
// premium_tier — never assumed — because boosts change it.
const SOUNDBOARD_CAPS: Record<number, number> = { 0: 8, 1: 16, 2: 32, 3: 48 };

export type SoundboardSlots = { used: number; cap: number; premiumTier: number };

async function fetchSlots(guildId: string, sounds: SoundboardSound[]): Promise<SoundboardSlots | null> {
  try {
    const guild = (await discordBotFetch(`/guilds/${encodeURIComponent(guildId)}`)) as {
      premium_tier?: unknown;
    } | null;
    const tier = Number(guild?.premium_tier);
    if (!Number.isFinite(tier) || !(tier in SOUNDBOARD_CAPS)) return null;
    return { used: sounds.filter((s) => s.custom).length, cap: SOUNDBOARD_CAPS[tier], premiumTier: tier };
  } catch {
    return null;
  }
}

async function listSounds(guildId: string): Promise<SoundboardSound[]> {
  const data = (await discordBotFetch(`/guilds/${encodeURIComponent(guildId)}/soundboard-sounds`)) as {
    items?: unknown;
  } | null;
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .filter(isRecord)
    .map(mapSound)
    .filter((s): s is SoundboardSound => s !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function discordErrorJson(session: DashboardAuthSession, error: unknown) {
  const message = error instanceof Error ? error.message : "Discord could not be reached.";
  const rateLimited = /rate limit/i.test(message);
  return dashboardAuthJson(
    {
      ok: false,
      error: rateLimited
        ? "Discord is rate limiting dashboard requests. Please wait a moment and try again."
        : message,
      error_code: rateLimited ? "rate_limited" : "discord_error",
      retryable: true,
    },
    502,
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
    try {
      const sounds = await listSounds(guildId);
      const slots = await fetchSlots(guildId, sounds);
      return dashboardAuthJson({ ok: true, guildId, sounds, slots }, 200, session);
    } catch (error) {
      return discordErrorJson(session, error);
    }
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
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
    const action = clean(body.action);

    if (action === "create") {
      const name = clean(body.name).slice(0, 32);
      if (name.length < 2) {
        return dashboardAuthJson(
          { ok: false, error: "Sound names must be 2–32 characters.", error_code: "bad_name" },
          400,
          session
        );
      }
      const dataUri = clean(body.sound);
      const match = /^data:audio\/(?:mpeg|mp3|ogg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUri);
      if (!match) {
        return dashboardAuthJson(
          { ok: false, error: "The clip must be an MP3 or Ogg file.", error_code: "bad_sound_data" },
          400,
          session
        );
      }
      // Decoded size from the base64 length (Discord's cap is 512 KB).
      const padding = match[1].endsWith("==") ? 2 : match[1].endsWith("=") ? 1 : 0;
      const byteSize = Math.floor((match[1].length * 3) / 4) - padding;
      if (byteSize > 512 * 1024) {
        return dashboardAuthJson(
          {
            ok: false,
            error: `That clip is ${(byteSize / 1024).toFixed(0)} KB — Discord's soundboard limit is 512 KB.`,
            error_code: "too_large",
          },
          400,
          session
        );
      }
      const volumeRaw = Number(body.volume);
      const volume = Number.isFinite(volumeRaw) ? Math.max(0, Math.min(1, volumeRaw)) : 1;
      const create: Record<string, unknown> = { name, sound: dataUri, volume };
      const emojiName = clean(body.emoji_name);
      if (emojiName) create.emoji_name = emojiName;
      // Slot check against the server's live boost-level cap, so a
      // full soundboard gets a plain answer here instead of Discord's
      // raw error. If the cap can't be read, the upload still goes
      // ahead and Discord's own answer stands.
      try {
        const existing = await listSounds(guildId);
        const slotsBefore = await fetchSlots(guildId, existing);
        if (slotsBefore && slotsBefore.used >= slotsBefore.cap) {
          return dashboardAuthJson(
            {
              ok: false,
              error: `This server's soundboard is full — ${slotsBefore.used} of ${slotsBefore.cap} clips used (Boost Level ${slotsBefore.premiumTier}). Delete a clip first, or the server needs more boosts for more slots.`,
              error_code: "soundboard_full",
              slots: slotsBefore,
            },
            409,
            session
          );
        }
      } catch {
        // Cap unreadable — proceed; Discord enforces the real limit.
      }
      try {
        const createdRaw = (await discordBotFetch(`/guilds/${encodeURIComponent(guildId)}/soundboard-sounds`, {
          method: "POST",
          body: JSON.stringify(create),
        })) as Record<string, unknown> | null;
        const created = createdRaw ? mapSound(createdRaw) : null;
        const sounds = await listSounds(guildId);
        const verified = created ? sounds.find((s) => s.id === created.id) : undefined;
        if (!created || !verified) {
          return dashboardAuthJson(
            {
              ok: false,
              error: "Discord answered, but the new clip could not be found on re-check.",
              error_code: "verify_failed",
              sounds,
            },
            409,
            session
          );
        }
        const slots = await fetchSlots(guildId, sounds);
        return dashboardAuthJson({ ok: true, guildId, verified: true, sounds, sound: verified, slots }, 200, session);
      } catch (error) {
        return discordErrorJson(session, error);
      }
    }

    const soundId = clean(body.sound_id);
    if (!/^\d+$/.test(soundId)) {
      return dashboardAuthJson({ ok: false, error: "Missing sound.", error_code: "bad_sound" }, 400, session);
    }
    const path = `/guilds/${encodeURIComponent(guildId)}/soundboard-sounds/${encodeURIComponent(soundId)}`;

    if (action === "update") {
      const name = clean(body.name).slice(0, 32);
      if (name.length < 2) {
        return dashboardAuthJson(
          { ok: false, error: "Sound names must be 2–32 characters.", error_code: "bad_name" },
          400,
          session
        );
      }
      const volumeRaw = Number(body.volume);
      const volume = Number.isFinite(volumeRaw) ? Math.max(0, Math.min(1, volumeRaw)) : 1;
      const patch: Record<string, unknown> = { name, volume };
      const emojiId = clean(body.emoji_id);
      const emojiName = clean(body.emoji_name);
      if (emojiId) {
        patch.emoji_id = emojiId;
        patch.emoji_name = null;
      } else if (emojiName) {
        patch.emoji_name = emojiName;
        patch.emoji_id = null;
      }
      try {
        await discordBotFetch(path, { method: "PATCH", body: JSON.stringify(patch) });
        const sounds = await listSounds(guildId);
        const updated = sounds.find((s) => s.id === soundId);
        if (!updated) {
          return dashboardAuthJson(
            { ok: false, error: "Discord answered, but the sound could not be found on re-check.", error_code: "verify_failed", sounds },
            409,
            session
          );
        }
        const mismatches: string[] = [];
        if (updated.name !== name) mismatches.push("name");
        if (Math.abs(updated.volume - volume) > 0.001) mismatches.push("volume");
        if (mismatches.length) {
          return dashboardAuthJson(
            {
              ok: false,
              error: `The edit did not stick for: ${mismatches.join(", ")}. The list shown now is what Discord actually has.`,
              error_code: "readback_mismatch",
              sounds,
            },
            409,
            session
          );
        }
        const slots = await fetchSlots(guildId, sounds);
        return dashboardAuthJson({ ok: true, guildId, verified: true, sounds, sound: updated, slots }, 200, session);
      } catch (error) {
        return discordErrorJson(session, error);
      }
    }

    if (action === "delete") {
      try {
        await discordBotFetch(path, { method: "DELETE" });
        const sounds = await listSounds(guildId);
        if (sounds.some((s) => s.id === soundId)) {
          return dashboardAuthJson(
            {
              ok: false,
              error: "Discord answered, but the sound is still there on re-check — it was not deleted.",
              error_code: "readback_mismatch",
              sounds,
            },
            409,
            session
          );
        }
        const slots = await fetchSlots(guildId, sounds);
        return dashboardAuthJson({ ok: true, guildId, verified: true, sounds, slots }, 200, session);
      } catch (error) {
        return discordErrorJson(session, error);
      }
    }

    return dashboardAuthJson({ ok: false, error: "Unknown soundboard action.", error_code: "bad_action" }, 400, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
