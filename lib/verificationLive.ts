// Verification snapshot types + normalization for the revamped
// Verification page (Slice 6). The data path mirrors Leveling /
// Starboard: the configuration lives in the bot's guild config and
// the pending-review queue in the bot's token store — the page
// queues `verification_snapshot` / `verification_update_settings` /
// `verification_decide` bot_commands and the bot derives everything
// through its own policy modules, verifies writes by read-back, and
// runs staff decisions through the same service functions the
// Discord staff panel calls. See app/api/dashboard/verification.
//
// Locked facts the page shows as information, never as editors
// (the bot has no such per-guild settings): the age gate is the
// provider flow's fixed over-21 unlock rule; provider routing
// (Didit first, Shufti overflow) is chosen on the verify site; and
// what gets stored is pass/fail + provider + date only — the page
// never receives document data or anything beyond the bot's own
// member-event allowlist.

export type VerificationModes = {
  simpleVerify: boolean;
  voiceVerify: boolean;
  idVerify: boolean;
  effectiveMode: string;
  idAllowed: boolean;
};

export type VerificationNamedId = { id: string | null; name: string | null };

export type VerificationConfig = {
  modes: VerificationModes;
  roles: { verified: VerificationNamedId; unverified: VerificationNamedId; resident: VerificationNamedId };
  channels: { verify: VerificationNamedId; vcVerify: VerificationNamedId; vcQueue: VerificationNamedId };
  unverifiedHandling: { waitTimerEnabled: boolean; kickHours: number };
  joinGate: { mode: string; threshold: number };
  ageGate: { minimumAge: number; editable: boolean };
  storageRule: string;
  providerRouting: { editable: boolean; primary: string; overflow: string };
};

export type VerificationQueueItem = {
  userId: string;
  name: string | null;
  channelId: string;
  channelName: string | null;
  submittedAt: string | null;
  expiresAt: string | null;
};

export type VerificationSnapshot = {
  status: "ok" | "storage_unavailable";
  config: VerificationConfig;
  queueAvailable: boolean;
  pendingCount: number | null;
  queue: VerificationQueueItem[];
  counts: {
    decidedThisMonth: { approved: number; denied: number } | null;
    providerThisMonth: {
      passed: number;
      failed: number;
      byProvider: { didit: number; shufti: number };
    } | null;
  };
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

function namedId(raw: unknown): VerificationNamedId {
  if (!isRecord(raw)) return { id: null, name: null };
  const id = clean(raw.id);
  return { id: id && id !== "0" ? id : null, name: clean(raw.name) || null };
}

export function verificationConfigFromBlock(raw: unknown): VerificationConfig | null {
  if (!isRecord(raw)) return null;
  const modes = isRecord(raw.modes) ? raw.modes : {};
  const roles = isRecord(raw.roles) ? raw.roles : {};
  const channels = isRecord(raw.channels) ? raw.channels : {};
  const handling = isRecord(raw.unverified_handling) ? raw.unverified_handling : {};
  const gate = isRecord(raw.join_gate) ? raw.join_gate : {};
  const age = isRecord(raw.age_gate) ? raw.age_gate : {};
  const routing = isRecord(raw.provider_routing) ? raw.provider_routing : {};
  return {
    modes: {
      simpleVerify: modes.simple_verify === true,
      voiceVerify: modes.voice_verify === true,
      idVerify: modes.id_verify === true,
      effectiveMode: clean(modes.effective_mode) || "disabled",
      idAllowed: modes.id_allowed === true,
    },
    roles: {
      verified: namedId(roles.verified),
      unverified: namedId(roles.unverified),
      resident: namedId(roles.resident),
    },
    channels: {
      verify: namedId(channels.verify),
      vcVerify: namedId(channels.vc_verify),
      vcQueue: namedId(channels.vc_queue),
    },
    unverifiedHandling: {
      waitTimerEnabled: handling.wait_timer_enabled === true,
      kickHours: Math.trunc(num(handling.kick_hours)) || 24,
    },
    joinGate: {
      mode: clean(gate.mode) || "off",
      threshold: Math.trunc(num(gate.threshold)) || 70,
    },
    ageGate: { minimumAge: Math.trunc(num(age.minimum_age)) || 21, editable: age.editable === true },
    storageRule: clean(raw.storage_rule) || "pass_fail_provider_date_only",
    providerRouting: {
      editable: routing.editable === true,
      primary: clean(routing.primary) || "didit",
      overflow: clean(routing.overflow) || "shufti",
    },
  };
}

export function verificationSnapshotFromResult(result: unknown): VerificationSnapshot | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "storage_unavailable") return null;
  const config = verificationConfigFromBlock(result.config);
  if (status === "ok" && !config) return null;
  const counts = isRecord(result.counts) ? result.counts : {};
  const decided = isRecord(counts.decided_this_month) ? counts.decided_this_month : null;
  const provider = isRecord(counts.provider_this_month) ? counts.provider_this_month : null;
  const byProvider = provider && isRecord(provider.by_provider) ? provider.by_provider : null;
  const queue = (Array.isArray(result.queue) ? result.queue : [])
    .filter(isRecord)
    .map((row) => ({
      userId: clean(row.user_id),
      name: clean(row.name) || null,
      channelId: clean(row.channel_id),
      channelName: clean(row.channel_name) || null,
      submittedAt: clean(row.submitted_at) || null,
      expiresAt: clean(row.expires_at) || null,
    }))
    .filter((row) => row.userId);
  return {
    status,
    config: config as VerificationConfig,
    queueAvailable: result.queue_available === true,
    pendingCount:
      result.pending_count === null || result.pending_count === undefined
        ? null
        : Math.trunc(num(result.pending_count)),
    queue,
    counts: {
      decidedThisMonth: decided
        ? { approved: Math.trunc(num(decided.approved)), denied: Math.trunc(num(decided.denied)) }
        : null,
      providerThisMonth: provider
        ? {
            passed: Math.trunc(num(provider.passed)),
            failed: Math.trunc(num(provider.failed)),
            byProvider: {
              didit: Math.trunc(num(byProvider?.didit)),
              shufti: Math.trunc(num(byProvider?.shufti)),
            },
          }
        : null,
    },
  };
}

export function verificationApplyFromResult(result: unknown): {
  status: "ok" | "mismatch" | "invalid" | "id_not_allowed" | "storage_unavailable";
  applied: string[];
  mismatches: string[];
  detail: string | null;
  config: VerificationConfig | null;
} | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (!["ok", "mismatch", "invalid", "id_not_allowed", "storage_unavailable"].includes(status)) return null;
  return {
    status: status as "ok" | "mismatch" | "invalid" | "id_not_allowed" | "storage_unavailable",
    applied: Array.isArray(result.applied) ? result.applied.map((item) => clean(item)).filter(Boolean) : [],
    mismatches: Array.isArray(result.mismatches)
      ? result.mismatches.map((item) => clean(item)).filter(Boolean)
      : [],
    detail: clean(result.detail) || null,
    config: verificationConfigFromBlock(result.config),
  };
}

export function verificationDecideFromResult(result: unknown): {
  status: "ok" | "failed" | "not_pending" | "staff_unavailable" | "invalid";
  decision: string;
  recordedDecision: string | null;
  message: string | null;
} | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (!["ok", "failed", "not_pending", "staff_unavailable", "invalid"].includes(status)) return null;
  return {
    status: status as "ok" | "failed" | "not_pending" | "staff_unavailable" | "invalid",
    decision: clean(result.decision),
    recordedDecision: clean(result.recorded_decision) || null,
    message: clean(result.message) || null,
  };
}
