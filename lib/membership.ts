import { Client } from "pg";
import { env } from "@/lib/env";

// Dank Shield Pro coverage is stored by the bot in a plain Postgres table,
// public.dank_membership_guild_links (user_id, guild_id, linked_at) — see
// stoney_verify/services/membership.py. The bot checks the link owner's live
// Discord entitlement at click time; the dashboard can truthfully report the
// link itself, which is what this module reads (read-only) through the same
// SUPABASE_DB_URL connection the dashboard already uses for migrations.

export type GuildProLink = {
  available: boolean;
  linked: boolean;
  linkedByUserId: string | null;
  linkedAt: string | null;
};

export async function getGuildProLink(guildId: string): Promise<GuildProLink> {
  const dbUrl = String(env.supabaseDbUrl || "").trim();
  const gid = String(guildId || "").trim();
  if (!dbUrl || !gid) return { available: false, linked: false, linkedByUserId: null, linkedAt: null };
  const client = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  try {
    await client.connect();
    const result = await client.query(
      "select user_id, guild_id, linked_at from public.dank_membership_guild_links where guild_id = $1 limit 1",
      [gid]
    );
    const row = result.rows?.[0];
    if (!row) return { available: true, linked: false, linkedByUserId: null, linkedAt: null };
    return {
      available: true,
      linked: true,
      linkedByUserId: row.user_id !== null && row.user_id !== undefined ? String(row.user_id) : null,
      linkedAt: row.linked_at ? new Date(row.linked_at).toISOString() : null,
    };
  } catch {
    return { available: false, linked: false, linkedByUserId: null, linkedAt: null };
  } finally {
    await client.end().catch(() => undefined);
  }
}
