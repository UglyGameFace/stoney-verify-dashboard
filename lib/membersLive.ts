// Members snapshot + detail types and normalization for the revamped
// Members page (Slice 7). The data path mirrors Slices 2–6: the
// roster lives in the bot's member cache and the enrichment stores
// are split across databases the dashboard cannot join (leveling
// Postgres, quarantine Postgres, Supabase warns / member_events), so
// the page queues `members_snapshot` / `member_detail` bot_commands
// and the bot returns rows with search / filters / pagination
// already applied. See app/api/dashboard/members.
//
// The page's one write — restoring a quarantined member's roles —
// reuses Slice 2's `quarantine_restore` command (the same function
// the Discord incident post's Restore Roles button runs); the result
// is normalized here and always verified by re-reading the member
// detail before the page calls it done.
//
// Availability is per store and travels with the data: xp /
// quarantine / warns can each be unavailable while the roster still
// renders. Nothing here invents a value for an unavailable store —
// unavailable reads as null, and the page says so.

export type MemberRoleRef = { id: string | null; name: string | null };

export type MemberRow = {
  userId: string;
  name: string;
  username: string | null;
  isBot: boolean;
  avatarUrl: string | null;
  roles: MemberRoleRef[];
  roleCount: number;
  verified: boolean;
  hasUnverifiedRole: boolean;
  quarantined: boolean;
  /** Discord presence string from the bot ("online" | "idle" | "dnd" |
   * "offline"); only meaningful when the snapshot's presenceAvailable
   * is true — without the presences intent every row reads offline. */
  status: string;
  xp: number | null;
  level: number | null;
  warns: number | null;
  joinedAt: string | null;
};

export type MembersSnapshot = {
  status: "ok" | "storage_unavailable" | "roster_unavailable";
  memberCount: number;
  rosterCount: number;
  rosterPartial: boolean;
  counts: { total: number; verified: number; unverified: number; quarantined: number; online: number | null };
  /** True when the bot connected with the presences intent and the
   * online count / per-member statuses are real. False means presence
   * is unavailable — counts.online is null, never a fabricated 0. */
  presenceAvailable: boolean;
  xpAvailable: boolean;
  quarantineAvailable: boolean;
  warnsAvailable: boolean;
  filter: string;
  roleId: string | null;
  search: string;
  page: number;
  pageSize: number;
  pageCount: number;
  totalFiltered: number;
  roles: MemberRoleRef[];
  members: MemberRow[];
};

export type MemberIdResult = {
  result: string;
  passed: boolean | null;
  provider: string | null;
  decidedAt: string | null;
};

export type MemberDetail = {
  status: "ok" | "storage_unavailable" | "member_not_found" | "invalid";
  member: {
    userId: string;
    name: string;
    username: string | null;
    isBot: boolean;
    avatarUrl: string | null;
    inGuild: boolean;
    joinedAt: string | null;
    accountCreatedAt: string | null;
    roles: MemberRoleRef[];
  } | null;
  verification: {
    available: boolean;
    hasVerifiedRole: boolean;
    hasUnverifiedRole: boolean;
    idResult: MemberIdResult | null;
    lastDecision: { decision: string | null; decidedAt: string | null } | null;
  };
  leveling: {
    xp: number;
    level: number;
    intoLevel: number;
    nextLevelXp: number;
    progressPct: number;
    rank: number | null;
    optedOut: boolean;
  } | null;
  levelingAvailable: boolean;
  quarantine: {
    held: boolean;
    reason: string;
    heldAt: string | null;
    savedRoles: MemberRoleRef[];
  };
  quarantineAvailable: boolean;
  warns: { reason: string; createdAt: string | null }[] | null;
  history: { eventType: string; title: string; createdAt: string | null }[] | null;
};

export type QuarantineRestoreOutcome = {
  status: "restored" | "already_closed" | "member_absent" | "storage_unavailable" | "unknown";
  granted: string[];
  skipped: string[];
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function nullableNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function roleRef(raw: unknown): MemberRoleRef {
  if (!isRecord(raw)) return { id: null, name: null };
  const id = clean(raw.id);
  return { id: id && id !== "0" ? id : null, name: clean(raw.name) || null };
}

function roleRefs(raw: unknown): MemberRoleRef[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(roleRef).filter((role) => role.name || role.id);
}

function memberRow(raw: unknown): MemberRow | null {
  if (!isRecord(raw)) return null;
  const userId = clean(raw.user_id);
  if (!userId) return null;
  return {
    userId,
    name: clean(raw.name) || userId,
    username: clean(raw.username) || null,
    isBot: raw.is_bot === true,
    avatarUrl: clean(raw.avatar_url) || null,
    roles: roleRefs(raw.roles),
    roleCount: Math.trunc(num(raw.role_count)),
    verified: raw.verified === true,
    hasUnverifiedRole: raw.has_unverified_role === true,
    quarantined: raw.quarantined === true,
    status: clean(raw.status) || "offline",
    xp: nullableNum(raw.xp),
    level: nullableNum(raw.level),
    warns: nullableNum(raw.warns),
    joinedAt: clean(raw.joined_at) || null,
  };
}

export function membersSnapshotFromResult(raw: unknown): MembersSnapshot | null {
  if (!isRecord(raw)) return null;
  const status = clean(raw.status);
  if (status !== "ok" && status !== "storage_unavailable" && status !== "roster_unavailable") {
    return null;
  }
  const counts = isRecord(raw.counts) ? raw.counts : {};
  const members = Array.isArray(raw.members)
    ? raw.members.map(memberRow).filter((row): row is MemberRow => row !== null)
    : [];
  return {
    status,
    memberCount: Math.trunc(num(raw.member_count)),
    rosterCount: Math.trunc(num(raw.roster_count)),
    rosterPartial: raw.roster_partial === true,
    counts: {
      total: Math.trunc(num(counts.total)),
      verified: Math.trunc(num(counts.verified)),
      unverified: Math.trunc(num(counts.unverified)),
      quarantined: Math.trunc(num(counts.quarantined)),
      online: typeof counts.online === "number" ? Math.trunc(counts.online) : null,
    },
    presenceAvailable: raw.presence_available === true,
    xpAvailable: raw.xp_available === true,
    quarantineAvailable: raw.quarantine_available === true,
    warnsAvailable: raw.warns_available === true,
    filter: clean(raw.filter) || "all",
    roleId: clean(raw.role_id) || null,
    search: clean(raw.search),
    page: Math.max(1, Math.trunc(num(raw.page)) || 1),
    pageSize: Math.trunc(num(raw.page_size)) || 25,
    pageCount: Math.max(1, Math.trunc(num(raw.page_count)) || 1),
    totalFiltered: Math.trunc(num(raw.total_filtered)),
    roles: roleRefs(raw.roles),
    members,
  };
}

export function memberDetailFromResult(raw: unknown): MemberDetail | null {
  if (!isRecord(raw)) return null;
  const status = clean(raw.status);
  if (!["ok", "storage_unavailable", "member_not_found", "invalid"].includes(status)) {
    return null;
  }
  const memberRaw = isRecord(raw.member) ? raw.member : null;
  const verificationRaw = isRecord(raw.verification) ? raw.verification : {};
  const idRaw = isRecord(verificationRaw.id_result) ? verificationRaw.id_result : null;
  const decisionRaw = isRecord(verificationRaw.last_decision) ? verificationRaw.last_decision : null;
  const levelingRaw = isRecord(raw.leveling) ? raw.leveling : null;
  const quarantineRaw = isRecord(raw.quarantine) ? raw.quarantine : {};
  return {
    status: status as MemberDetail["status"],
    member: memberRaw
      ? {
          userId: clean(memberRaw.user_id),
          name: clean(memberRaw.name) || clean(memberRaw.user_id),
          username: clean(memberRaw.username) || null,
          isBot: memberRaw.is_bot === true,
          avatarUrl: clean(memberRaw.avatar_url) || null,
          inGuild: memberRaw.in_guild === true,
          joinedAt: clean(memberRaw.joined_at) || null,
          accountCreatedAt: clean(memberRaw.account_created_at) || null,
          roles: roleRefs(memberRaw.roles),
        }
      : null,
    verification: {
      available: verificationRaw.available === true,
      hasVerifiedRole: verificationRaw.has_verified_role === true,
      hasUnverifiedRole: verificationRaw.has_unverified_role === true,
      idResult: idRaw
        ? {
            result: clean(idRaw.result) || "unknown",
            passed: typeof idRaw.passed === "boolean" ? idRaw.passed : null,
            provider: clean(idRaw.provider) || null,
            decidedAt: clean(idRaw.decided_at) || null,
          }
        : null,
      lastDecision: decisionRaw
        ? {
            decision: clean(decisionRaw.decision) || null,
            decidedAt: clean(decisionRaw.decided_at) || null,
          }
        : null,
    },
    leveling: levelingRaw
      ? {
          xp: Math.trunc(num(levelingRaw.xp)),
          level: Math.trunc(num(levelingRaw.level)),
          intoLevel: Math.trunc(num(levelingRaw.into_level)),
          nextLevelXp: Math.trunc(num(levelingRaw.next_level_xp)),
          progressPct: Math.trunc(num(levelingRaw.progress_pct)),
          rank: nullableNum(levelingRaw.rank),
          optedOut: levelingRaw.opted_out === true,
        }
      : null,
    levelingAvailable: raw.leveling_available === true,
    quarantine: {
      held: quarantineRaw.held === true,
      reason: clean(quarantineRaw.reason),
      heldAt: clean(quarantineRaw.held_at) || null,
      savedRoles: roleRefs(quarantineRaw.saved_roles),
    },
    quarantineAvailable: raw.quarantine_available === true,
    warns: Array.isArray(raw.warns)
      ? raw.warns
          .filter(isRecord)
          .map((row) => ({ reason: clean(row.reason), createdAt: clean(row.created_at) || null }))
      : null,
    history: Array.isArray(raw.history)
      ? raw.history
          .filter(isRecord)
          .map((row) => ({
            eventType: clean(row.event_type),
            title: clean(row.title),
            createdAt: clean(row.created_at) || null,
          }))
      : null,
  };
}

export function quarantineRestoreFromResult(raw: unknown): QuarantineRestoreOutcome | null {
  if (!isRecord(raw)) return null;
  const status = clean(raw.status);
  const known = ["restored", "already_closed", "member_absent", "storage_unavailable"];
  return {
    status: (known.includes(status) ? status : "unknown") as QuarantineRestoreOutcome["status"],
    granted: Array.isArray(raw.granted) ? raw.granted.map(clean).filter(Boolean) : [],
    skipped: Array.isArray(raw.skipped) ? raw.skipped.map(clean).filter(Boolean) : [],
  };
}
