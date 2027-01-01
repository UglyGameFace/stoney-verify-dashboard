// Backups snapshot types + normalization for the revamped
// Backups page (Slice 6). The data path mirrors the other revamp
// slices: snapshots live in the bot's own Postgres
// (dank_server_backups), the schedule in its guild config, and the
// restore engine is plan-first — the page queues `backups_snapshot`
// / `backups_update_schedule` / `backup_create` /
// `backup_restore_plan` / `backup_restore_execute` /
// `backup_set_pinned` / `backup_delete` bot commands. The plan
// command is a dry run (nothing changes); execute rebuilds the plan
// bot-side and runs the engine's own apply, which preflights again
// and takes a pre-restore safety backup first. Snapshot bodies never
// travel to the dashboard — list rows are metadata only.
//
// Retention (10 per server, pinned exempt) is a bot code constant,
// shown as information, never an editor.

export type BackupSchedule = {
  enabled: boolean;
  interval: string;
  lastRunAt: string | null;
  intervals: string[];
};

export type BackupRestoreState = {
  status: string | null;
  startedAt: string | null;
  startedBy: string | null;
  finishedAt: string | null;
  failure: string | null;
  planMode: string | null;
};

export type BackupRow = {
  backupId: number;
  label: string;
  createdBy: string | null;
  createdAt: string | null;
  snapshotBytes: number;
  schemaVersion: number;
  pinned: boolean;
  restoreState: BackupRestoreState | null;
};

export type BackupsSnapshot = {
  status: "ok" | "storage_unavailable";
  backupsAvailable: boolean;
  schedule: BackupSchedule;
  retention: { maxPerGuild: number; pinnedExempt: boolean; editable: boolean };
  premiumGateConfigured: boolean;
  backups: BackupRow[];
  lastRestore: ({ backupId: number } & BackupRestoreState) | null;
};

export type RestorePlanItem = {
  kind: string;
  key: string;
  action: string;
  status: string;
  name: string | null;
};

export type RestorePlan = {
  status: "ok" | "not_found" | "invalid";
  backup: BackupRow | null;
  counts: {
    creates: number;
    updates: number;
    skips: number;
    blocked: number;
    deleteCandidates: number;
    blockedReasons: string[];
    settingChanges: string[];
    actionable: number;
  };
  items: RestorePlanItem[];
  preflightErrors: string[];
};

export type RestoreExecuteResult = {
  status: "ok" | "failed" | "not_found" | "invalid" | "pro_required";
  detail: string | null;
  result: {
    ok: boolean;
    applied: number;
    failure: string | null;
    compensated: number;
    residual: number;
    preRestoreBackupId: number | null;
    skippedDeletes: number;
    deleted: number;
  } | null;
  restoreState: BackupRestoreState | null;
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function backupRestoreStateFromBlock(raw: unknown): BackupRestoreState | null {
  if (!isRecord(raw)) return null;
  return {
    status: clean(raw.status) || null,
    startedAt: clean(raw.started_at) || null,
    startedBy: clean(raw.started_by) || null,
    finishedAt: clean(raw.finished_at) || null,
    failure: clean(raw.failure) || null,
    planMode: clean(raw.plan_mode) || null,
  };
}

export function backupRowFromBlock(raw: unknown): BackupRow | null {
  if (!isRecord(raw)) return null;
  const backupId = Math.trunc(num(raw.backup_id));
  if (!backupId) return null;
  return {
    backupId,
    label: clean(raw.label),
    createdBy: clean(raw.created_by) || null,
    createdAt: clean(raw.created_at) || null,
    snapshotBytes: Math.trunc(num(raw.snapshot_bytes)),
    schemaVersion: Math.trunc(num(raw.schema_version)) || 1,
    pinned: raw.pinned === true,
    restoreState: backupRestoreStateFromBlock(raw.restore_state),
  };
}

export function backupsSnapshotFromResult(result: unknown): BackupsSnapshot | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "storage_unavailable") return null;
  const scheduleRaw = isRecord(result.schedule) ? result.schedule : {};
  const retentionRaw = isRecord(result.retention) ? result.retention : {};
  const backups = (Array.isArray(result.backups) ? result.backups : [])
    .map((row) => backupRowFromBlock(row))
    .filter((row): row is BackupRow => row !== null);
  let lastRestore: BackupsSnapshot["lastRestore"] = null;
  if (isRecord(result.last_restore)) {
    const state = backupRestoreStateFromBlock(result.last_restore);
    if (state) lastRestore = { backupId: Math.trunc(num(result.last_restore.backup_id)), ...state };
  }
  return {
    status,
    backupsAvailable: result.backups_available === true,
    schedule: {
      enabled: scheduleRaw.enabled === true,
      interval: clean(scheduleRaw.interval) || "daily",
      lastRunAt: clean(scheduleRaw.last_run_at) || null,
      intervals: Array.isArray(scheduleRaw.intervals)
        ? scheduleRaw.intervals.map((item) => clean(item)).filter(Boolean)
        : ["daily", "weekly"],
    },
    retention: {
      maxPerGuild: Math.trunc(num(retentionRaw.max_per_guild)) || 10,
      pinnedExempt: retentionRaw.pinned_exempt === true,
      editable: retentionRaw.editable === true,
    },
    premiumGateConfigured: result.premium_gate_configured === true,
    backups,
    lastRestore,
  };
}

export function backupScheduleApplyFromResult(result: unknown): {
  status: "ok" | "mismatch" | "invalid" | "storage_unavailable";
  applied: string[];
  mismatches: string[];
  schedule: BackupSchedule | null;
} | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (!["ok", "mismatch", "invalid", "storage_unavailable"].includes(status)) return null;
  let schedule: BackupSchedule | null = null;
  if (isRecord(result.schedule)) {
    schedule = {
      enabled: result.schedule.enabled === true,
      interval: clean(result.schedule.interval) || "daily",
      lastRunAt: clean(result.schedule.last_run_at) || null,
      intervals: Array.isArray(result.schedule.intervals)
        ? result.schedule.intervals.map((item) => clean(item)).filter(Boolean)
        : ["daily", "weekly"],
    };
  }
  return {
    status: status as "ok" | "mismatch" | "invalid" | "storage_unavailable",
    applied: Array.isArray(result.applied) ? result.applied.map((item) => clean(item)).filter(Boolean) : [],
    mismatches: Array.isArray(result.mismatches)
      ? result.mismatches.map((item) => clean(item)).filter(Boolean)
      : [],
    schedule,
  };
}

export function restorePlanFromResult(result: unknown): RestorePlan | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (!["ok", "not_found", "invalid"].includes(status)) return null;
  const countsRaw = isRecord(result.counts) ? result.counts : {};
  return {
    status: status as RestorePlan["status"],
    backup: backupRowFromBlock(result.backup),
    counts: {
      creates: Math.trunc(num(countsRaw.creates)),
      updates: Math.trunc(num(countsRaw.updates)),
      skips: Math.trunc(num(countsRaw.skips)),
      blocked: Math.trunc(num(countsRaw.blocked)),
      deleteCandidates: Math.trunc(num(countsRaw.delete_candidates)),
      blockedReasons: Array.isArray(countsRaw.blocked_reasons)
        ? countsRaw.blocked_reasons.map((item) => clean(item)).filter(Boolean)
        : [],
      settingChanges: Array.isArray(countsRaw.setting_changes)
        ? countsRaw.setting_changes.map((item) => clean(item)).filter(Boolean)
        : [],
      actionable: Math.trunc(num(countsRaw.actionable)),
    },
    items: (Array.isArray(result.items) ? result.items : [])
      .filter(isRecord)
      .map((row) => ({
        kind: clean(row.kind),
        key: clean(row.key),
        action: clean(row.action),
        status: clean(row.status),
        name: clean(row.name) || null,
      })),
    preflightErrors: Array.isArray(result.preflight_errors)
      ? result.preflight_errors.map((item) => clean(item)).filter(Boolean)
      : [],
  };
}

export function restoreExecuteFromResult(result: unknown): RestoreExecuteResult | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (!["ok", "failed", "not_found", "invalid", "pro_required"].includes(status)) return null;
  const inner = isRecord(result.result) ? result.result : null;
  return {
    status: status as RestoreExecuteResult["status"],
    detail: clean(result.detail) || null,
    result: inner
      ? {
          ok: inner.ok === true,
          applied: Math.trunc(num(inner.applied)),
          failure: clean(inner.failure) || null,
          compensated: Math.trunc(num(inner.compensated)),
          residual: Math.trunc(num(inner.residual)),
          preRestoreBackupId: Math.trunc(num(inner.pre_restore_backup_id)) || null,
          skippedDeletes: Math.trunc(num(inner.skipped_deletes)),
          deleted: Math.trunc(num(inner.deleted)),
        }
      : null,
    restoreState: backupRestoreStateFromBlock(result.restore_state),
  };
}
