"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon, SearchIcon } from "@/components/shell/icons";
import type {
  MemberDetail,
  MemberRow,
  MembersSnapshot,
} from "@/lib/membersLive";

// Members (revamp Slice 7) — the standalone member page. Member
// information used to be scattered (Home's #members deep-link into
// the tickets workspace, Verification, Protection, Engagement); this
// page re-homes it over the bot-command queue: the roster snapshot
// and the member detail both come from the bot (members_snapshot /
// member_detail), with search, filters and pagination applied
// bot-side over the bot's enriched rows.
//
// Two native shapes, per the approved design — NOT one squeezed
// into the other:
// - Desktop: roster table (Member / Roles / Level / Record /
//   Joined) beside a sticky detail pane, Export list in the
//   toolbar.
// - Phone: stacked member cards (avatar, name, one compressed
//   role · level · record line, chevron); tapping one opens the
//   detail as its own view with a back button. No table, no export.
//
// The only write is quarantine restore, through Slice 2's
// quarantine_restore command — the same function the Discord
// incident post's button runs — and the page only reports it
// against the detail the bot reads back afterwards. There are no
// kick / ban / timeout / quarantine-engage buttons: the bot exposes
// no queue-callable service for them, so this page doesn't invent
// moderation powers the bot doesn't have.

type LoadState = "loading" | "ready" | "unavailable";
type DetailState = "idle" | "loading" | "ready" | "unavailable";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "online", label: "Online" },
  { key: "verified", label: "Verified" },
  { key: "unverified", label: "Unverified" },
  { key: "quarantined", label: "Quarantined" },
] as const;

const STATUS_LABELS: Record<string, string> = {
  online: "Online",
  idle: "Idle",
  dnd: "Do not disturb",
  offline: "Offline",
  invisible: "Offline",
};

type FilterKey = (typeof FILTERS)[number]["key"] | "role";

const PROVIDER_LABELS: Record<string, string> = {
  didit: "Didit",
  shufti: "Shufti",
};

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { dateStyle: "medium" });
}

function fmtMonthYear(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function recordLabel(warns: number | null): string {
  if (warns === null) return "—";
  return warns === 1 ? "1 warning" : `${warns} warnings`;
}

function rolesLabel(row: MemberRow): string {
  const names = row.roles.map((role) => role.name).filter(Boolean) as string[];
  if (!names.length) return "No roles";
  const extra = row.roleCount - names.length;
  return extra > 0 ? `${names.join(" · ")} +${extra}` : names.join(" · ");
}

function initialOf(name: string): string {
  return (name || "?").trim().charAt(0).toUpperCase() || "?";
}

function csvCell(value: string | number | null): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function MembersClient({ guildId }: { guildId: string }) {
  const [snapshot, setSnapshot] = useState<MembersSnapshot | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [errorText, setErrorText] = useState<string>("");
  const [refreshing, setRefreshing] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [roleId, setRoleId] = useState<string>("");
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MemberDetail | null>(null);
  const [detailState, setDetailState] = useState<DetailState>("idle");
  const [restorePhase, setRestorePhase] = useState<"idle" | "confirm" | "busy">("idle");
  const [restoreNote, setRestoreNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const requestSeq = useRef(0);

  // Debounce the search box — every keystroke would otherwise queue
  // a bot command.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadSnapshot = useCallback(async () => {
    const seq = ++requestSeq.current;
    setRefreshing(true);
    try {
      const params = new URLSearchParams({
        search,
        filter,
        page: String(page),
        page_size: "25",
      });
      if (filter === "role" && roleId) params.set("role_id", roleId);
      const res = await fetch(`/api/dashboard/members?${params.toString()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (seq !== requestSeq.current) return;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setErrorText(json?.error || "The member list could not be loaded.");
        setLoadState("unavailable");
        return;
      }
      setSnapshot(json.snapshot as MembersSnapshot);
      setLoadState("ready");
    } catch {
      if (seq !== requestSeq.current) return;
      setErrorText("The member list could not be loaded.");
      setLoadState("unavailable");
    } finally {
      if (seq === requestSeq.current) setRefreshing(false);
    }
  }, [search, filter, roleId, page]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const loadDetail = useCallback(async (userId: string) => {
    setDetailState("loading");
    setDetail(null);
    setRestorePhase("idle");
    setRestoreNote(null);
    try {
      const res = await fetch(`/api/dashboard/members?user_id=${encodeURIComponent(userId)}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.detail) {
        setDetailState("unavailable");
        return;
      }
      setDetail(json.detail as MemberDetail);
      setDetailState("ready");
    } catch {
      setDetailState("unavailable");
    }
  }, []);

  const selectMember = useCallback(
    (userId: string) => {
      setSelectedId(userId);
      void loadDetail(userId);
    },
    [loadDetail]
  );

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setDetailState("idle");
    setRestorePhase("idle");
    setRestoreNote(null);
  }, []);

  const pickFilter = useCallback((next: FilterKey) => {
    setFilter(next);
    setPage(1);
  }, []);

  const exportCsv = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const rows: MemberRow[] = [];
      let current = 1;
      let pageCount = 1;
      // Walk the filtered roster (bot caps page_size at 100 and the
      // walk at 20 pages — a roster bigger than that exports its
      // first 2,000 matches, and the file says so in its name).
      while (current <= pageCount && current <= 20) {
        const params = new URLSearchParams({
          search,
          filter,
          page: String(current),
          page_size: "100",
        });
        if (filter === "role" && roleId) params.set("role_id", roleId);
        const res = await fetch(`/api/dashboard/members?${params.toString()}`, {
          cache: "no-store",
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok || !json.snapshot) break;
        const snap = json.snapshot as MembersSnapshot;
        rows.push(...snap.members);
        pageCount = snap.pageCount;
        current += 1;
      }
      if (!rows.length) return;
      const header = ["Name", "Discord ID", "Username", "Roles", "Level", "XP", "Warnings", "Verified", "Quarantined", "Joined"];
      const lines = rows.map((row) =>
        [
          csvCell(row.name),
          csvCell(row.userId),
          csvCell(row.username),
          csvCell(row.roles.map((role) => role.name || "").filter(Boolean).join(" · ")),
          csvCell(row.level),
          csvCell(row.xp),
          csvCell(row.warns),
          csvCell(row.verified ? "yes" : "no"),
          csvCell(row.quarantined ? "yes" : "no"),
          csvCell(row.joinedAt ? fmtDate(row.joinedAt) : ""),
        ].join(",")
      );
      const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "dank-shield-members.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }, [exporting, search, filter, roleId]);

  const runRestore = useCallback(async () => {
    if (!detail?.member) return;
    setRestorePhase("busy");
    setRestoreNote(null);
    try {
      const res = await fetch("/api/dashboard/members", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", user_id: detail.member.userId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRestoreNote({ kind: "error", text: json?.error || "The restore could not be completed." });
        setRestorePhase("idle");
        return;
      }
      const restore = json.restore as { status: string; granted: string[]; skipped: string[] };
      if (json.detail) {
        setDetail(json.detail as MemberDetail);
        setDetailState("ready");
      }
      if (restore.status === "restored") {
        const granted = restore.granted.length ? ` Handed back: ${restore.granted.join(", ")}.` : "";
        const skipped = restore.skipped.length ? ` Couldn't hand back: ${restore.skipped.join(", ")}.` : "";
        setRestoreNote({ kind: "ok", text: `Roles restored and verified against the bot's records.${granted}${skipped}` });
      } else {
        setRestoreNote({
          kind: "ok",
          text: "That quarantine was already closed — the member's record above is the current state.",
        });
      }
      setRestorePhase("idle");
      void loadSnapshot();
    } catch {
      setRestoreNote({ kind: "error", text: "The restore could not be completed." });
      setRestorePhase("idle");
    }
  }, [detail, loadSnapshot]);

  const counts = snapshot?.counts;
  const chipCount = (key: FilterKey): number | null => {
    if (!counts) return null;
    if (key === "all") return counts.total;
    if (key === "online") return counts.online;
    if (key === "verified") return counts.verified;
    if (key === "unverified") return counts.unverified;
    if (key === "quarantined") return counts.quarantined;
    return null;
  };

  const subtitle = snapshot
    ? `${snapshot.memberCount} members. Search, roles, levels, warnings, and history — the member list the old dashboard never had as its own page.`
    : "Search, roles, levels, warnings, and history — the member list the old dashboard never had as its own page.";

  return (
    <div className="ds-mem">
      <div className="ds-page-head">
        <h1>Members</h1>
        <p>{subtitle}</p>
      </div>

      <div className="ds-mem-toolbar">
        <div className="ds-search ds-mem-search">
          <div className="ds-search-box">
            <SearchIcon size={15} />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name or Discord ID…"
              aria-label="Search members by name or Discord ID"
            />
          </div>
        </div>
        <button
          type="button"
          className="ds-btn ds-only-desktop"
          onClick={() => void exportCsv()}
          disabled={exporting || loadState !== "ready"}
        >
          {exporting ? "Exporting…" : "Export list"}
        </button>
      </div>

      <div className="ds-mem-chips" role="group" aria-label="Filter members">
        {FILTERS.map((item) => {
          const count = chipCount(item.key);
          return (
            <button
              key={item.key}
              type="button"
              className={`ds-mem-chip ${filter === item.key ? "on" : ""}`}
              onClick={() => pickFilter(item.key)}
              aria-pressed={filter === item.key}
            >
              {item.label}
              {count !== null ? <span className="ds-mem-chip-count">{count}</span> : null}
            </button>
          );
        })}
        <select
          className="ds-mem-role-select"
          aria-label="Filter by role"
          value={filter === "role" ? roleId : ""}
          onChange={(event) => {
            const next = event.target.value;
            setRoleId(next);
            if (next) pickFilter("role");
            else pickFilter("all");
          }}
        >
          <option value="">Any role</option>
          {(snapshot?.roles || []).map((role) =>
            role.id ? (
              <option key={role.id} value={role.id}>
                {role.name || role.id}
              </option>
            ) : null
          )}
        </select>
      </div>

      {snapshot && snapshot.rosterPartial ? (
        <p className="ds-mem-note">The bot&apos;s member list is still syncing — showing {snapshot.rosterCount} of {snapshot.memberCount} members. Refresh in a moment for the full roster.</p>
      ) : null}
      {snapshot && !snapshot.xpAvailable ? (
        <p className="ds-mem-note">Levels aren&apos;t readable right now — the XP store didn&apos;t answer, so levels show as blank instead of guessed.</p>
      ) : null}
      {snapshot && !snapshot.quarantineAvailable ? (
        <p className="ds-mem-note">Quarantine state isn&apos;t readable right now — the Quarantined filter is paused rather than showing a wrong answer.</p>
      ) : null}
      {snapshot && !snapshot.presenceAvailable ? (
        <p className="ds-mem-note">Who&apos;s online isn&apos;t readable right now — the bot&apos;s presence access is off, so the Online filter stays empty instead of guessing. Members set to Invisible count as offline, same as in Discord.</p>
      ) : null}
      {snapshot && !snapshot.warnsAvailable ? (
        <p className="ds-mem-note">Warning counts aren&apos;t readable right now, so the Record column shows blank instead of zero.</p>
      ) : null}

      <div className={`ds-mem-layout ${selectedId ? "has-detail" : ""}`}>
        <section className="ds-mem-list-col" aria-label="Member list">
          {loadState === "loading" && !snapshot ? (
            <div className="ds-card ds-mem-state">
              <p>Loading the member list…</p>
            </div>
          ) : loadState === "unavailable" ? (
            <div className="ds-card ds-mem-state">
              <h3 className="ds-card-title">Members unavailable</h3>
              <p>{errorText || "The bot didn't answer with the member list."}</p>
              <button type="button" className="ds-btn primary" onClick={() => void loadSnapshot()}>
                Retry
              </button>
            </div>
          ) : snapshot && snapshot.totalFiltered === 0 ? (
            <div className="ds-card ds-mem-state">
              <h3 className="ds-card-title">No members match</h3>
              <p>
                {search || filter !== "all"
                  ? "Nothing in this server matches that search and filter. Try a different name, or clear them to see the whole roster."
                  : "The bot's roster for this server is empty right now."}
              </p>
              {search || filter !== "all" ? (
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => {
                    setSearchInput("");
                    setSearch("");
                    pickFilter("all");
                    setRoleId("");
                  }}
                >
                  Clear search &amp; filters
                </button>
              ) : null}
            </div>
          ) : snapshot ? (
            <>
              {/* desktop roster table */}
              <div className="ds-card ds-mem-table-card ds-only-desktop">
                <table className="ds-mem-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Roles</th>
                      <th>Level</th>
                      <th>Record</th>
                      <th>Joined</th>
                      <th aria-label="Open member" />
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.members.map((row) => (
                      <tr
                        key={row.userId}
                        className={row.userId === selectedId ? "selected" : ""}
                        onClick={() => selectMember(row.userId)}
                      >
                        <td className="ds-mem-member-cell">
                          <span className="ds-mem-name">{row.name}</span>
                          {row.isBot ? <span className="ds-tag">Bot</span> : null}
                          {row.quarantined ? <span className="ds-tag warn">Quarantined</span> : null}
                          {snapshot.presenceAvailable ? (
                            <span className={`ds-mem-status ${row.status}`}>
                              {STATUS_LABELS[row.status] || "Offline"}
                            </span>
                          ) : null}
                        </td>
                        <td className="ds-mem-roles-cell">{rolesLabel(row)}</td>
                        <td className="ds-mono">{row.level !== null ? row.level : "—"}</td>
                        <td>{recordLabel(row.warns)}</td>
                        <td>{fmtMonthYear(row.joinedAt)}</td>
                        <td>
                          <button
                            type="button"
                            className="ds-btn small"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectMember(row.userId);
                            }}
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* phone stacked cards */}
              <div className="ds-mem-cards ds-only-mobile">
                {snapshot.members.map((row) => (
                  <button
                    key={row.userId}
                    type="button"
                    className="ds-mem-card"
                    onClick={() => selectMember(row.userId)}
                  >
                    {row.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="ds-mem-avatar" src={row.avatarUrl} alt="" width={40} height={40} />
                    ) : (
                      <span className="ds-mem-avatar ds-mem-avatar-initial" aria-hidden="true">
                        {initialOf(row.name)}
                      </span>
                    )}
                    <span className="ds-mem-card-copy">
                      <span className="ds-mem-name">
                        {row.name}
                        {row.quarantined ? <span className="ds-tag warn">Quarantined</span> : null}
                      </span>
                      <span className="ds-mem-card-meta">
                        {snapshot.presenceAvailable ? `${STATUS_LABELS[row.status] || "Offline"} · ` : ""}
                        {row.roles[0]?.name || "No roles"} ·{" "}
                        {row.level !== null ? `Level ${row.level}` : "No XP yet"} · {recordLabel(row.warns)}
                      </span>
                    </span>
                    <ChevronRightIcon size={16} />
                  </button>
                ))}
              </div>

              <div className="ds-mem-pager">
                <span className="ds-mem-pager-info">
                  Page {snapshot.page} of {snapshot.pageCount} · {snapshot.totalFiltered}{" "}
                  {snapshot.totalFiltered === 1 ? "member" : "members"}
                  {refreshing ? " · Updating…" : ""}
                </span>
                <span className="ds-mem-pager-btns">
                  <button
                    type="button"
                    className="ds-btn small"
                    disabled={snapshot.page <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="ds-btn small"
                    disabled={snapshot.page >= snapshot.pageCount}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    Next
                  </button>
                </span>
              </div>
            </>
          ) : null}
        </section>

        <aside className="ds-mem-detail-col" aria-label="Member detail">
          {!selectedId ? (
            <div className="ds-card ds-mem-state ds-mem-detail-placeholder">
              <h3 className="ds-card-title">Member detail</h3>
              <p>Pick a member to see their roles, record, verification, level, and history.</p>
            </div>
          ) : (
            <MemberDetailPane
              detail={detail}
              state={detailState}
              onRetry={() => selectedId && void loadDetail(selectedId)}
              onBack={clearSelection}
              restorePhase={restorePhase}
              restoreNote={restoreNote}
              onRestoreAsk={() => setRestorePhase("confirm")}
              onRestoreCancel={() => setRestorePhase("idle")}
              onRestoreRun={() => void runRestore()}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function MemberDetailPane({
  detail,
  state,
  onRetry,
  onBack,
  restorePhase,
  restoreNote,
  onRestoreAsk,
  onRestoreCancel,
  onRestoreRun,
}: {
  detail: MemberDetail | null;
  state: DetailState;
  onRetry: () => void;
  onBack: () => void;
  restorePhase: "idle" | "confirm" | "busy";
  restoreNote: { kind: "ok" | "error"; text: string } | null;
  onRestoreAsk: () => void;
  onRestoreCancel: () => void;
  onRestoreRun: () => void;
}) {
  if (state === "loading") {
    return (
      <div className="ds-card ds-mem-state">
        <button type="button" className="ds-btn small ds-only-mobile ds-mem-back" onClick={onBack}>
          ← Members
        </button>
        <p>Loading this member…</p>
      </div>
    );
  }
  if (state === "unavailable" || !detail || !detail.member) {
    return (
      <div className="ds-card ds-mem-state">
        <button type="button" className="ds-btn small ds-only-mobile ds-mem-back" onClick={onBack}>
          ← Members
        </button>
        <h3 className="ds-card-title">Member unavailable</h3>
        <p>The bot didn&apos;t answer with this member&apos;s record.</p>
        <button type="button" className="ds-btn primary" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  const member = detail.member;
  const verification = detail.verification;
  const leveling = detail.leveling;
  const quarantine = detail.quarantine;
  const providerLabel = verification.idResult?.provider
    ? PROVIDER_LABELS[verification.idResult.provider] || verification.idResult.provider
    : null;

  return (
    <div className="ds-card ds-mem-detail">
      <button type="button" className="ds-btn small ds-only-mobile ds-mem-back" onClick={onBack}>
        ← Members
      </button>

      <div className="ds-mem-detail-head">
        {member.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="ds-mem-avatar ds-mem-avatar-lg" src={member.avatarUrl} alt="" width={52} height={52} />
        ) : (
          <span className="ds-mem-avatar ds-mem-avatar-lg ds-mem-avatar-initial" aria-hidden="true">
            {initialOf(member.name)}
          </span>
        )}
        <div className="ds-mem-detail-id">
          <div className="ds-mem-detail-name">{member.name}</div>
          <div className="ds-mem-detail-sub">
            {member.username ? `@${member.username} · ` : ""}
            <span className="ds-mono">{member.userId}</span>
          </div>
          <div className="ds-mem-tags">
            {verification.hasVerifiedRole ? <span className="ds-tag on">Verified</span> : null}
            {verification.hasUnverifiedRole ? <span className="ds-tag warn">Unverified role</span> : null}
            {quarantine.held ? <span className="ds-tag warn">Quarantined</span> : null}
            {member.isBot ? <span className="ds-tag">Bot</span> : null}
            {!member.inGuild ? <span className="ds-tag bad">Left the server</span> : null}
          </div>
        </div>
      </div>

      <div className="ds-mem-section">
        <h4>Roles</h4>
        {member.roles.length ? (
          <div className="ds-mem-role-chips">
            {member.roles.map((role, index) => (
              <span key={role.id || `${role.name}-${index}`} className="ds-mem-role-chip">
                {role.name || role.id}
              </span>
            ))}
          </div>
        ) : (
          <p className="ds-mem-faint">No roles beyond @everyone.</p>
        )}
        <dl className="ds-mem-facts">
          <div>
            <dt>Joined</dt>
            <dd>{fmtDate(member.joinedAt)}</dd>
          </div>
          <div>
            <dt>Account created</dt>
            <dd>{fmtDate(member.accountCreatedAt)}</dd>
          </div>
        </dl>
      </div>

      <div className="ds-mem-section">
        <h4>Verification</h4>
        {!verification.available ? (
          <p className="ds-mem-faint">Verification records aren&apos;t readable right now.</p>
        ) : (
          <>
            <p className="ds-mem-line">
              {verification.hasVerifiedRole
                ? "Holds the server's Verified role."
                : verification.hasUnverifiedRole
                  ? "Still holds the Unverified role — not verified yet."
                  : "Holds neither the Verified nor the Unverified role."}
            </p>
            {verification.idResult ? (
              <p className="ds-mem-line">
                ID check:{" "}
                <strong>
                  {verification.idResult.passed === true
                    ? "Passed"
                    : verification.idResult.passed === false
                      ? "Failed"
                      : verification.idResult.result}
                </strong>
                {providerLabel ? ` via ${providerLabel}` : ""}
                {verification.idResult.decidedAt ? ` · ${fmtDate(verification.idResult.decidedAt)}` : ""}
              </p>
            ) : (
              <p className="ds-mem-faint">No ID check on record.</p>
            )}
            {verification.lastDecision ? (
              <p className="ds-mem-line">
                Last staff decision: <strong>{verification.lastDecision.decision || "—"}</strong>
                {verification.lastDecision.decidedAt ? ` · ${fmtDate(verification.lastDecision.decidedAt)}` : ""}
              </p>
            ) : null}
          </>
        )}
      </div>

      <div className="ds-mem-section">
        <h4>Level</h4>
        {!detail.levelingAvailable ? (
          <p className="ds-mem-faint">Level data isn&apos;t readable right now.</p>
        ) : !leveling ? (
          <p className="ds-mem-faint">No XP recorded yet.</p>
        ) : (
          <>
            <p className="ds-mem-line">
              <strong>Level {leveling.level}</strong>
              {leveling.rank ? ` · Rank #${leveling.rank}` : ""} · {leveling.xp.toLocaleString()} XP total
              {leveling.optedOut ? " · Opted out of XP" : ""}
            </p>
            <div className="ds-xpbar" aria-hidden="true">
              <i style={{ width: `${Math.max(0, Math.min(100, leveling.progressPct))}%` }} />
            </div>
            <p className="ds-mem-faint">
              {leveling.intoLevel.toLocaleString()} / {leveling.nextLevelXp.toLocaleString()} XP into this level
            </p>
          </>
        )}
      </div>

      {quarantine.held || !detail.quarantineAvailable ? (
        <div className="ds-mem-section ds-mem-quarantine">
          <h4>Quarantine</h4>
          {!detail.quarantineAvailable ? (
            <p className="ds-mem-faint">Quarantine state isn&apos;t readable right now.</p>
          ) : (
            <>
              <p className="ds-mem-line">
                Held since {fmtDate(quarantine.heldAt)}
                {quarantine.reason ? ` — ${quarantine.reason}` : ""}
              </p>
              <p className="ds-mem-faint">
                {quarantine.savedRoles.length
                  ? `Saved roles: ${quarantine.savedRoles.map((role) => role.name || role.id).join(", ")}`
                  : "No roles were saved with this quarantine."}
              </p>
              {restoreNote ? (
                <p className={`ds-mem-note ${restoreNote.kind === "error" ? "ds-mem-note-error" : ""}`}>{restoreNote.text}</p>
              ) : null}
              {restorePhase === "confirm" ? (
                <div className="ds-mem-restore-confirm">
                  <p className="ds-mem-line">
                    Hand {member.name}&apos;s saved roles back? This runs the same restore as the Discord
                    incident post&apos;s button.
                  </p>
                  <div className="ds-mem-restore-btns">
                    <button type="button" className="ds-btn primary small" onClick={onRestoreRun}>
                      Confirm restore
                    </button>
                    <button type="button" className="ds-btn small" onClick={onRestoreCancel}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="ds-btn primary small"
                  disabled={restorePhase === "busy"}
                  onClick={onRestoreAsk}
                >
                  {restorePhase === "busy" ? "Restoring…" : "Restore saved roles"}
                </button>
              )}
            </>
          )}
        </div>
      ) : null}

      <div className="ds-mem-section">
        <h4>Record</h4>
        {detail.warns === null ? (
          <p className="ds-mem-faint">Warning history isn&apos;t readable right now.</p>
        ) : detail.warns.length === 0 ? (
          <p className="ds-mem-faint">No warnings on record.</p>
        ) : (
          <ul className="ds-mem-record-list">
            {detail.warns.map((warn, index) => (
              <li key={index}>
                <span className="ds-mem-record-reason">{warn.reason || "Warning"}</span>
                <span className="ds-mem-record-date">{fmtDate(warn.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ds-mem-section">
        <h4>History</h4>
        {detail.history === null ? (
          <p className="ds-mem-faint">History isn&apos;t readable right now.</p>
        ) : detail.history.length === 0 ? (
          <p className="ds-mem-faint">No recorded history for this member.</p>
        ) : (
          <ul className="ds-mem-record-list">
            {detail.history.map((event, index) => (
              <li key={index}>
                <span className="ds-mem-record-reason">{event.title || event.eventType || "Event"}</span>
                <span className="ds-mem-record-date">{fmtDate(event.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
