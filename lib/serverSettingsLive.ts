// Server-basics snapshot/apply shapes for the dashboard, mirroring
// the bot's server_settings_dashboard module. Ids cross the queue as
// strings on this side; null means "not set".

export type ServerSettings = {
  staffRoleId: string | null;
  modlogChannelId: string | null;
};

export type ServerSettingsSnapshot = {
  status: string;
  settings: ServerSettings;
  names: { staffRole: string | null; modlogChannel: string | null };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function idOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return /^\d+$/.test(text) ? text : null;
}

export function serverSettingsFromRaw(raw: unknown): ServerSettings | null {
  if (!isRecord(raw)) return null;
  return {
    staffRoleId: idOrNull(raw.staff_role_id),
    modlogChannelId: idOrNull(raw.modlog_channel_id),
  };
}

export function serverSettingsSnapshotFromResult(result: unknown): ServerSettingsSnapshot | null {
  if (!isRecord(result)) return null;
  const settings = serverSettingsFromRaw(result.settings);
  if (!settings) return null;
  const names = isRecord(result.names) ? result.names : {};
  return {
    status: String(result.status || ""),
    settings,
    names: {
      staffRole: typeof names.staff_role === "string" && names.staff_role ? names.staff_role : null,
      modlogChannel: typeof names.modlog_channel === "string" && names.modlog_channel ? names.modlog_channel : null,
    },
  };
}

export function serverSettingsApplyFromResult(result: unknown): {
  status: string;
  error: string | null;
  applied: string[];
  mismatches: string[];
  settings: ServerSettings | null;
} | null {
  if (!isRecord(result)) return null;
  return {
    status: String(result.status || ""),
    error: typeof result.error === "string" && result.error ? result.error : null,
    applied: Array.isArray(result.applied) ? result.applied.map(String) : [],
    mismatches: Array.isArray(result.mismatches) ? result.mismatches.map(String) : [],
    settings: serverSettingsFromRaw(result.settings),
  };
}
