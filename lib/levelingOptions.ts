import { discordBotFetch } from "@/lib/discord-api";
import type { GuildChannelOption, GuildRoleOption } from "@/lib/levelingLive";

// Guild channel / role options for the Leveling page pickers (bot
// token, server-side only — same approach as Protection's channel
// list). Kept out of levelingLive.ts so the client components that
// import its types never pull the bot-token API into the browser
// bundle.

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function listGuildLevelingChannels(guildId: string): Promise<GuildChannelOption[]> {
  const gid = clean(guildId);
  if (!gid) return [];
  try {
    const channels = (await discordBotFetch(`/guilds/${encodeURIComponent(gid)}/channels`)) as
      | Record<string, unknown>[]
      | null;
    if (!Array.isArray(channels)) return [];
    const kindByType = new Map<number, GuildChannelOption["kind"]>([
      [0, "text"],
      [2, "voice"],
      [5, "announcement"],
    ]);
    return channels
      .filter((channel) => channel && kindByType.has(Number(channel.type)))
      .map((channel) => ({
        id: clean(channel.id),
        name: clean(channel.name),
        kind: kindByType.get(Number(channel.type)) as GuildChannelOption["kind"],
      }))
      .filter((channel) => channel.id && channel.name)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function listGuildLevelingRoles(guildId: string): Promise<GuildRoleOption[]> {
  const gid = clean(guildId);
  if (!gid) return [];
  try {
    const roles = (await discordBotFetch(`/guilds/${encodeURIComponent(gid)}/roles`)) as
      | Record<string, unknown>[]
      | null;
    if (!Array.isArray(roles)) return [];
    return roles
      .filter((role) => role && clean(role.id) && clean(role.id) !== gid && role.managed !== true)
      .map((role) => ({
        id: clean(role.id),
        name: clean(role.name),
        position: num(role.position),
      }))
      .filter((role) => role.name)
      .sort((a, b) => b.position - a.position)
      .map(({ id, name }) => ({ id, name }));
  } catch {
    return [];
  }
}
