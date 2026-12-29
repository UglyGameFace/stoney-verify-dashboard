import { createServerSupabase } from "@/lib/supabase-server";

// Reads and writes the bot's canonical per-guild config storage.
//
// The bot (stoney_verify/guild_config.py) stores one row per guild in
// `guild_configs` (fallback table `guild_config`). A row is flat columns plus
// up to four JSON payloads (settings, config, metadata, meta). The bot merges
// a row by layering the JSON payloads in that order and then letting flat
// columns win. This module mirrors that merge exactly for reads.
//
// Writes go through the bot's own atomic patch RPC
// (patch_dank_guild_config_compact, falling back to patch_dank_guild_config) —
// the same RPC the bot itself calls, granted to the service role. The RPC
// merges only the supplied keys under a row lock and strips database-owned
// keys, so a dashboard write can never clobber unrelated bot settings.

const CONFIG_TABLES = ["guild_configs", "guild_config"] as const;
const JSON_KEYS = ["settings", "config", "metadata", "meta"] as const;

export type GuildConfig = Record<string, unknown>;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function mergeGuildConfigRow(row: Record<string, unknown> | null | undefined): GuildConfig {
  const merged: GuildConfig = {};
  if (!isRecord(row)) return merged;
  for (const key of JSON_KEYS) {
    const nested = row[key];
    if (isRecord(nested)) Object.assign(merged, nested);
  }
  for (const [key, value] of Object.entries(row)) {
    if ((JSON_KEYS as readonly string[]).includes(key)) continue;
    if (value !== null && value !== undefined) merged[key] = value;
  }
  return merged;
}

export async function readGuildConfig(guildId: string): Promise<{ config: GuildConfig; found: boolean }> {
  const gid = clean(guildId);
  if (!gid) return { config: {}, found: false };
  const supabase = createServerSupabase();
  for (const table of CONFIG_TABLES) {
    try {
      const { data, error } = await supabase.from(table).select("*").eq("guild_id", gid).limit(1);
      if (error) continue;
      const row = Array.isArray(data) ? data[0] : null;
      if (row) return { config: mergeGuildConfigRow(row as Record<string, unknown>), found: true };
    } catch {
      // Table may not exist in this deployment; try the next fallback.
    }
  }
  return { config: {}, found: false };
}

function isMissingFunctionError(error: unknown): boolean {
  const text = String((error as { message?: unknown })?.message || error || "").toLowerCase();
  return (
    text.includes("patch_dank_guild_config") &&
    (text.includes("could not find") || text.includes("does not exist") || text.includes("schema cache") || text.includes("pgrst202"))
  );
}

export async function patchGuildConfig(
  guildId: string,
  patch: Record<string, unknown>
): Promise<{ ok: boolean; error: string | null }> {
  const gid = clean(guildId);
  if (!gid) return { ok: false, error: "Missing guild id" };
  const entries = Object.entries(patch || {}).filter(([, value]) => value !== undefined && value !== null);
  if (!entries.length) return { ok: false, error: "Nothing to save" };
  const cleanPatch = Object.fromEntries(entries);
  const supabase = createServerSupabase();
  const params = { p_guild_id: gid, p_patch: cleanPatch, p_clear_keys: [] as string[] };
  try {
    const { error } = await supabase.rpc("patch_dank_guild_config_compact", params);
    if (!error) return { ok: true, error: null };
    if (!isMissingFunctionError(error)) {
      return { ok: false, error: String((error as { message?: unknown })?.message || "Config save failed") };
    }
  } catch (err) {
    if (!isMissingFunctionError(err)) {
      return { ok: false, error: err instanceof Error ? err.message : "Config save failed" };
    }
  }
  try {
    const { error } = await supabase.rpc("patch_dank_guild_config", params);
    if (error) return { ok: false, error: String((error as { message?: unknown })?.message || "Config save failed") };
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Config save failed" };
  }
}

export function cfgBool(config: GuildConfig, key: string, fallback: boolean): boolean {
  const value = config?.[key];
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(text)) return true;
  if (["0", "false", "no", "n", "off"].includes(text)) return false;
  return fallback;
}

export function cfgString(config: GuildConfig, key: string, fallback = ""): string {
  const value = config?.[key];
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

export function cfgInt(config: GuildConfig, key: string, fallback: number): number {
  const value = Number(config?.[key]);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

export function cfgList(config: GuildConfig, key: string): string[] {
  const value = config?.[key];
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(item)).filter(Boolean);
}
