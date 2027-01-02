import {
  dashboardAuthErrorJson,
  dashboardAuthJson,
  requireDashboardStaffSession,
  type DashboardAuthSession,
} from "@/lib/dashboard-auth";
import { patchGuildConfig, readGuildConfig } from "@/lib/guildConfig";
import { antiNukeFromConfig } from "@/lib/serverState";
import { readSpamGuardSettings, saveSpamGuardSettings, SPAM_MODES, type SpamGuardSettings } from "@/lib/spamGuard";
import {
  getProtectionLiveState,
  panicFromConfig,
  securityDepthFromConfig,
  securityDepthToConfig,
  SECURITY_DEPTH_KEY,
  type SecurityDepthSettings,
} from "@/lib/protectionLive";
import {
  queuePanicEngage,
  queuePanicLift,
  queueQuarantineList,
  queueQuarantineRestore,
  queueRaidEngage,
  queueRaidLift,
} from "@/lib/botCommands";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Protection settings for the selected server.
//
// Writes use only contracts the current bot honours:
// - Anti-nuke lives in guild_configs and is written through the bot's own
//   atomic patch RPC (lib/guildConfig.ts).
// - SpamGuard lives in guild_security_settings and is upserted in the bot's
//   own payload shape (lib/spamGuard.ts).
// Both handlers read the state back after saving and return it, so the UI
// shows what the bot will actually run, not what was requested.

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function actor(session: DashboardAuthSession) {
  return {
    id: clean(session.user?.discord_id || session.discordUser?.id || ""),
    name: clean(session.user?.username || session.discordUser?.username || ""),
  };
}

function boolField(body: Record<string, unknown>, key: string): boolean | undefined {
  const value = body[key];
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(text)) return true;
  if (["0", "false", "no", "off"].includes(text)) return false;
  return undefined;
}

function intField(body: Record<string, unknown>, key: string, min: number, max: number): number | undefined {
  const value = Number(body[key]);
  if (!Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export async function GET(request: Request) {
  let session: DashboardAuthSession | null = null;
  try {
    session = await requireDashboardStaffSession();
    const guildId = clean(session.selectedGuildId);
    if (!guildId) {
      return dashboardAuthJson({ ok: false, error: "Select a server first.", error_code: "selected_server_required" }, 409, session);
    }
    const { config } = await readGuildConfig(guildId);
    if (new URL(request.url).searchParams.get("view") === "panic") {
      return dashboardAuthJson({ ok: true, guildId, live: { panic: panicFromConfig(config) } }, 200, session);
    }
    const [spamGuard, live] = await Promise.all([readSpamGuardSettings(guildId), getProtectionLiveState(guildId, config)]);
    return dashboardAuthJson({ ok: true, guildId, antiNuke: antiNukeFromConfig(config), spamGuard, live, canManage: session.isServerManager }, 200, session);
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
      return dashboardAuthJson({ ok: false, error: "Select a server first.", error_code: "selected_server_required" }, 409, session);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const scope = clean(body.scope);
    const patch = (body.patch && typeof body.patch === "object" ? body.patch : {}) as Record<string, unknown>;

    if (scope === "antinuke") {
      const configPatch: Record<string, unknown> = {};
      const enabled = boolField(patch, "enabled");
      if (enabled !== undefined) configPatch.antinuke_enabled = enabled;
      const mode = clean(patch.mode).toLowerCase();
      if (mode === "alert" || mode === "contain") configPatch.antinuke_mode = mode;
      const windowSeconds = intField(patch, "windowSeconds", 5, 120);
      if (windowSeconds !== undefined) configPatch.antinuke_window_seconds = windowSeconds;
      const thresholds: [string, string][] = [
        ["channelDeleteThreshold", "antinuke_channel_delete_threshold"],
        ["roleDeleteThreshold", "antinuke_role_delete_threshold"],
        ["banThreshold", "antinuke_ban_threshold"],
        ["kickThreshold", "antinuke_kick_threshold"],
        ["webhookCreateThreshold", "antinuke_webhook_create_threshold"],
      ];
      for (const [field, key] of thresholds) {
        const value = intField(patch, field, 2, 25);
        if (value !== undefined) configPatch[key] = value;
      }
      const escalation = boolField(patch, "protectRoleEscalation");
      if (escalation !== undefined) configPatch.antinuke_protect_role_escalation = escalation;
      if (!Object.keys(configPatch).length) {
        return dashboardAuthJson({ ok: false, error: "No valid anti-nuke changes were sent.", error_code: "empty_patch" }, 400, session);
      }
      const result = await patchGuildConfig(guildId, configPatch);
      if (!result.ok) {
        return dashboardAuthJson({ ok: false, error: result.error || "Anti-nuke save failed.", error_code: "config_save_failed" }, 502, session);
      }
      const { config } = await readGuildConfig(guildId);
      return dashboardAuthJson({ ok: true, guildId, antiNuke: antiNukeFromConfig(config), saved: Object.keys(configPatch) }, 200, session);
    }

    if (scope === "spamguard") {
      const spamPatch: Partial<SpamGuardSettings> = {};
      const enabled = boolField(patch, "enabled");
      if (enabled !== undefined) spamPatch.enabled = enabled;
      const mode = clean(patch.mode).toLowerCase();
      if ((SPAM_MODES as readonly string[]).includes(mode)) spamPatch.mode = mode as SpamGuardSettings["mode"];
      const applyVerified = boolField(patch, "applyToVerifiedUsers");
      if (applyVerified !== undefined) spamPatch.applyToVerifiedUsers = applyVerified;
      const externalOnly = boolField(patch, "blockExternalInvitesOnly");
      if (externalOnly !== undefined) spamPatch.blockExternalInvitesOnly = externalOnly;
      const allowServer = boolField(patch, "allowServerInvites");
      if (allowServer !== undefined) spamPatch.allowServerInvites = allowServer;
      const numbers: [keyof SpamGuardSettings, string, number, number][] = [
        ["windowSeconds", "windowSeconds", 5, 60],
        ["messageThreshold", "messageThreshold", 3, 20],
        ["duplicateThreshold", "duplicateThreshold", 2, 12],
        ["inviteThreshold", "inviteThreshold", 1, 12],
        ["multiInviteImmediate", "multiInviteImmediate", 2, 8],
        ["deleteHistory", "deleteHistory", 0, 100],
        ["timeoutMinutes", "timeoutMinutes", 1, 1440],
        ["cooldownSeconds", "cooldownSeconds", 5, 300],
      ];
      for (const [field, bodyKey, min, max] of numbers) {
        const value = intField(patch, bodyKey, min, max);
        if (value !== undefined) (spamPatch as Record<string, unknown>)[field] = value;
      }
      if (!Object.keys(spamPatch).length) {
        return dashboardAuthJson({ ok: false, error: "No valid SpamGuard changes were sent.", error_code: "empty_patch" }, 400, session);
      }
      const result = await saveSpamGuardSettings(guildId, spamPatch, actor(session));
      if (!result.ok) {
        return dashboardAuthJson({ ok: false, error: result.error || "SpamGuard save failed.", error_code: "spamguard_save_failed" }, 502, session);
      }
      return dashboardAuthJson({ ok: true, guildId, spamGuard: result.settings }, 200, session);
    }

    if (scope === "security") {
      // Security-depth settings (panic automation, acting raid mode,
      // honeypot) — one object in the guild config, merged field by
      // field over the bot's current settings and written whole, then
      // read back so the page shows what the bot will run.
      const { config } = await readGuildConfig(guildId);
      const next: SecurityDepthSettings = { ...securityDepthFromConfig(config) };
      const panicAuto = boolField(patch, "panicAutoTrigger");
      if (panicAuto !== undefined) next.panicAutoTrigger = panicAuto;
      const liftRaw = Number(patch.panicAutoLiftMinutes);
      if (Number.isFinite(liftRaw)) {
        const lift = Math.trunc(liftRaw);
        next.panicAutoLiftMinutes = lift <= 0 ? 0 : Math.min(240, lift);
      }
      const raidEnabled = boolField(patch, "raidModeEnabled");
      if (raidEnabled !== undefined) next.raidModeEnabled = raidEnabled;
      const raidAge = intField(patch, "raidMinAccountAgeDays", 1, 90);
      if (raidAge !== undefined) next.raidMinAccountAgeDays = raidAge;
      const raidDuration = intField(patch, "raidDurationMinutes", 5, 240);
      if (raidDuration !== undefined) next.raidDurationMinutes = raidDuration;
      if ("honeypotChannelId" in patch) {
        const channelId = clean(patch.honeypotChannelId);
        next.honeypotChannelId = /^\d+$/.test(channelId) ? channelId : "";
      }
      const honeypotAction = clean(patch.honeypotAction).toLowerCase();
      if (honeypotAction === "timeout" || honeypotAction === "kick") next.honeypotAction = honeypotAction;
      const honeypotTimeout = intField(patch, "honeypotTimeoutMinutes", 1, 40320);
      if (honeypotTimeout !== undefined) next.honeypotTimeoutMinutes = honeypotTimeout;
      const result = await patchGuildConfig(guildId, { [SECURITY_DEPTH_KEY]: securityDepthToConfig(next) });
      if (!result.ok) {
        return dashboardAuthJson({ ok: false, error: result.error || "Security settings save failed.", error_code: "config_save_failed" }, 502, session);
      }
      const after = await readGuildConfig(guildId);
      const live = await getProtectionLiveState(guildId, after.config);
      return dashboardAuthJson({ ok: true, guildId, live }, 200, session);
    }

    // Bot-command scopes: panic, raid and quarantine restore change
    // Discord-side state, so they are queued for the bot's command
    // worker, which runs the bot's own functions. The client polls
    // /api/bot-commands/<id> and then re-reads this route's GET.
    const commandScopes: Record<string, () => Promise<{ id: string }>> = {
      panic_engage: () => queuePanicEngage({ guildId, actorId: actor(session).id, actorName: actor(session).name }),
      panic_lift: () => queuePanicLift({ guildId, actorId: actor(session).id, actorName: actor(session).name }),
      raid_engage: () => queueRaidEngage({ guildId, actorId: actor(session).id, actorName: actor(session).name }),
      raid_lift: () => queueRaidLift({ guildId, actorId: actor(session).id, actorName: actor(session).name }),
      quarantine_restore: () => {
        const userId = clean(patch.userId);
        if (!userId) throw new Error("Missing userId");
        return queueQuarantineRestore({ guildId, userId, requestedBy: actor(session).id });
      },
      quarantine_list: () => queueQuarantineList({ guildId, requestedBy: actor(session).id }),
    };
    // Engaging panic or raid mode disrupts the whole server, so those two
    // are manager-only (owner decision 2027-01-01). Lifting either mode
    // and restoring a quarantined member are recovery actions and stay
    // open to all staff.
    if ((scope === "panic_engage" || scope === "raid_engage") && !session.isServerManager) {
      return dashboardAuthJson(
        {
          ok: false,
          error: "This action is manager-only. Ask someone with the Manage Server permission to do it.",
          error_code: "manager_access_required",
        },
        403,
        session
      );
    }

    const queue = commandScopes[scope];
    if (queue) {
      const command = await queue();
      return dashboardAuthJson({ ok: true, guildId, commandId: command.id, action: scope }, 202, session);
    }

    return dashboardAuthJson({ ok: false, error: "Unknown settings scope.", error_code: "unknown_scope" }, 400, session);
  } catch (error) {
    return dashboardAuthErrorJson(error, session);
  }
}
