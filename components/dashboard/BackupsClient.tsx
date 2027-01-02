"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BackupRow,
  BackupsSnapshot,
  RestoreExecuteResult,
  RestorePlan,
} from "@/lib/backupsLive";
import { restoreExecuteFromResult } from "@/lib/backupsLive";

// Backups (revamp Slice 6). Snapshots live in the bot's own Postgres
// and the schedule in its guild config, so everything goes through
// the bot-command queue. Restore follows the bot's own plan-first
// flow, exactly like its Discord panel: the page requests a DRY-RUN
// plan (the bot builds it and runs preflight — nothing changes),
// shows what the plan would do, and only on a separate explicit
// confirm queues the execute. The bot rebuilds the plan itself on
// execute (a plan is never round-tripped through this page), takes a
// pre-restore safety backup, and applies. Deletes are their own
// single-item confirm naming the backup — never bundled.

type LoadState = "loading" | "ready" | "unavailable";
type Status = { kind: "saved" | "error"; text: string } | null;

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function backupTitle(backup: BackupRow): string {
  return backup.label || `Snapshot — ${fmtDate(backup.createdAt)}`;
}

type PlanDialog = {
  backup: BackupRow;
  phase: "loading" | "plan" | "running" | "done" | "error";
  plan: RestorePlan | null;
  deleteConfirmed: boolean;
  execute: RestoreExecuteResult | null;
  error: string;
};

export default function BackupsClient() {
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<BackupsSnapshot | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [schedEnabled, setSchedEnabled] = useState(false);
  const [schedInterval, setSchedInterval] = useState("daily");
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleStatus, setScheduleStatus] = useState<Status>(null);
  const [creating, setCreating] = useState(false);
  const [createStatus, setCreateStatus] = useState<Status>(null);
  const [busyBackup, setBusyBackup] = useState<string>("");
  const [rowStatus, setRowStatus] = useState<Status>(null);
  const [planDialog, setPlanDialog] = useState<PlanDialog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/dashboard/backups", { cache: "no-store", credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        snapshot?: BackupsSnapshot;
        canManage?: boolean;
      } | null;
      if (!res.ok || !json?.ok || !json.snapshot) {
        setError(json?.error || "The backups snapshot could not be loaded.");
        setState("unavailable");
        return;
      }
      setCanManage(json.canManage === true);
      setSnapshot(json.snapshot);
      setSchedEnabled(json.snapshot.schedule.enabled);
      setSchedInterval(json.snapshot.schedule.interval);
      setState("ready");
    } catch {
      setError("The backups snapshot could not be loaded.");
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [load]);

  const saveSchedule = useCallback(async () => {
    setSavingSchedule(true);
    setScheduleStatus(null);
    try {
      const res = await fetch("/api/dashboard/backups", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "schedule",
          schedule: { enabled: schedEnabled, interval: schedInterval },
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        schedule?: { enabled: boolean; interval: string; lastRunAt: string | null };
      } | null;
      if (json?.schedule) {
        const next = json.schedule;
        setSnapshot((prev) =>
          prev ? { ...prev, schedule: { ...prev.schedule, enabled: next.enabled, interval: next.interval, lastRunAt: next.lastRunAt } } : prev
        );
        setSchedEnabled(next.enabled);
        setSchedInterval(next.interval);
      }
      if (res.ok && json?.ok) {
        setScheduleStatus({ kind: "saved", text: "Saved — the bot read it back and it matches." });
      } else {
        setScheduleStatus({ kind: "error", text: json?.error || "The save failed. Nothing was claimed." });
      }
    } catch {
      setScheduleStatus({ kind: "error", text: "The save could not reach the server. Try again." });
    } finally {
      setSavingSchedule(false);
    }
  }, [schedEnabled, schedInterval]);

  const createNow = useCallback(async () => {
    setCreating(true);
    setCreateStatus(null);
    try {
      const res = await fetch("/api/dashboard/backups", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create" }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && json?.ok) {
        setCreateStatus({ kind: "saved", text: "Snapshot taken — the list below is read back from the bot." });
        void load();
      } else {
        setCreateStatus({ kind: "error", text: json?.error || "The backup could not be created." });
      }
    } catch {
      setCreateStatus({ kind: "error", text: "The request could not reach the server. Try again." });
    } finally {
      setCreating(false);
    }
  }, [load]);

  const togglePin = useCallback(async (backup: BackupRow) => {
    setBusyBackup(`pin:${backup.backupId}`);
    setRowStatus(null);
    try {
      const res = await fetch("/api/dashboard/backups", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pin", backup_id: backup.backupId, pinned: !backup.pinned }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && json?.ok) {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                backups: prev.backups.map((row) =>
                  row.backupId === backup.backupId ? { ...row, pinned: !backup.pinned } : row
                ),
              }
            : prev
        );
        setRowStatus({
          kind: "saved",
          text: backup.pinned
            ? `“${backupTitle(backup)}” unpinned — it can rotate out again.`
            : `“${backupTitle(backup)}” pinned — it will never rotate out.`,
        });
      } else {
        setRowStatus({ kind: "error", text: json?.error || "The pin change failed." });
      }
    } catch {
      setRowStatus({ kind: "error", text: "The request could not reach the server. Try again." });
    } finally {
      setBusyBackup("");
    }
  }, []);

  const openPlan = useCallback(async (backup: BackupRow) => {
    setPlanDialog({ backup, phase: "loading", plan: null, deleteConfirmed: false, execute: null, error: "" });
    try {
      const res = await fetch("/api/dashboard/backups", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "plan", backup_id: backup.backupId }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        plan?: RestorePlan;
      } | null;
      if (!res.ok || !json?.ok || !json.plan) {
        setPlanDialog((prev) =>
          prev ? { ...prev, phase: "error", error: json?.error || "The restore plan could not be built." } : prev
        );
        return;
      }
      setPlanDialog((prev) => (prev ? { ...prev, phase: "plan", plan: json.plan ?? null } : prev));
    } catch {
      setPlanDialog((prev) =>
        prev ? { ...prev, phase: "error", error: "The request could not reach the server. Try again." } : prev
      );
    }
  }, []);

  const runExecute = useCallback(
    async (dialog: PlanDialog) => {
      setPlanDialog({ ...dialog, phase: "running", error: "" });
      let commandId = "";
      try {
        const res = await fetch("/api/dashboard/backups", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "execute",
            backup_id: dialog.backup.backupId,
            delete_confirmed: dialog.deleteConfirmed,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          commandId?: string;
        } | null;
        if (!res.ok || !json?.ok || !json.commandId) {
          setPlanDialog((prev) =>
            prev ? { ...prev, phase: "error", error: json?.error || "The restore could not be queued." } : prev
          );
          return;
        }
        commandId = json.commandId;
      } catch {
        setPlanDialog((prev) =>
          prev ? { ...prev, phase: "error", error: "The request could not reach the server. Try again." } : prev
        );
        return;
      }

      const started = Date.now();
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/bot-commands/${commandId}`, {
            cache: "no-store",
            credentials: "same-origin",
          });
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            command?: { status?: string; result?: Record<string, unknown>; error?: string };
          } | null;
          const command = json?.command;
          if (!command) return;
          if (command.status === "completed") {
            if (pollRef.current) clearInterval(pollRef.current);
            const execute = restoreExecuteFromResult((command.result || {}) as Record<string, unknown>);
            setPlanDialog((prev) => (prev ? { ...prev, phase: "done", execute } : prev));
            void load();
          } else if (command.status === "failed") {
            if (pollRef.current) clearInterval(pollRef.current);
            setPlanDialog((prev) =>
              prev ? { ...prev, phase: "error", error: command.error || "The restore failed in the bot." } : prev
            );
          } else if (Date.now() - started > 10 * 60 * 1000) {
            if (pollRef.current) clearInterval(pollRef.current);
            setPlanDialog((prev) =>
              prev
                ? {
                    ...prev,
                    phase: "error",
                    error:
                      "The restore is taking longer than this page will wait. Check the server in Discord, then reload this page — the bot records the outcome either way.",
                  }
                : prev
            );
          }
        } catch {
          /* transient poll failure — keep polling */
        }
      }, 2500);
    },
    [load]
  );

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/dashboard/backups", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", backup_id: deleteTarget.backupId }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && json?.ok) {
        setRowStatus({ kind: "saved", text: `“${backupTitle(deleteTarget)}” deleted — confirmed gone by the bot.` });
        setDeleteTarget(null);
        void load();
      } else {
        setRowStatus({ kind: "error", text: json?.error || "The delete failed." });
        setDeleteTarget(null);
      }
    } catch {
      setRowStatus({ kind: "error", text: "The request could not reach the server. Try again." });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, load]);

  const lastRestore = snapshot?.lastRestore;
  const intervalOptions = snapshot?.schedule.intervals?.length ? snapshot.schedule.intervals : ["daily", "weekly"];

  return (
    <>
      <div className="ds-page-head">
        <p className="ds-crumb">System</p>
        <h1>Backups</h1>
        <p>
          Full-server snapshots — roles, channels, and settings — with a restore that shows its plan before it
          touches anything.
        </p>
      </div>

      {state === "loading" ? (
        <p className="ds-landing-note" role="status">
          <span className="ds-pulse-dot" /> Asking the bot for this server&apos;s backups…
        </p>
      ) : state === "unavailable" || !snapshot ? (
        <div className="ds-landing-error" role="alert">
          <p className="ds-landing-error-title">Backups couldn&apos;t load</p>
          <p className="ds-landing-error-cause">{error}</p>
          <p className="ds-landing-error-cause">
            Nothing here is guessed — when the bot answers, this page shows its real snapshots and schedule.
          </p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn primary" onClick={() => void load()}>
              Retry
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ds-bak-grid">
            <section className="ds-card" aria-label="Backup schedule">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Schedule</h3>
                  <div className="ds-card-sub">
                    {snapshot.schedule.lastRunAt
                      ? `Last automatic snapshot ${fmtDate(snapshot.schedule.lastRunAt)}`
                      : "No automatic snapshot has run yet"}
                  </div>
                </div>
                <span className={`ds-tag ${schedEnabled ? "on" : ""}`}>{schedEnabled ? "On" : "Off"}</span>
              </div>
              <div className="ds-toggle-row">
                <span className="ds-toggle-copy">
                  <span className="ds-toggle-label">Automatic backups</span>
                  <span className="ds-toggle-hint">
                    {schedInterval === "weekly" ? "Weekly" : "Nightly"} — the bot snapshots this server on its
                    own.
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={schedEnabled}
                  aria-label="Automatic backups"
                  className={`ds-switch ${schedEnabled ? "on" : ""}`}
                  onClick={() => setSchedEnabled((prev) => !prev)}
                >
                  <span className="ds-switch-knob" />
                </button>
              </div>
              <label className="ds-field ds-only-desktop">
                Frequency
                <select value={schedInterval} onChange={(event) => setSchedInterval(event.target.value)}>
                  {intervalOptions.map((option) => (
                    <option key={option} value={option}>
                      {option === "weekly" ? "Weekly" : option === "daily" ? "Nightly — every day" : option}
                    </option>
                  ))}
                </select>
              </label>
              <p className="ds-lvl-note">
                Keeps the newest {snapshot.retention.maxPerGuild} snapshots — pinned ones are never rotated out.
              </p>
              <div className="ds-lvl-foot">
                <button type="button" className="ds-btn primary" onClick={() => void saveSchedule()} disabled={savingSchedule}>
                  {savingSchedule ? "Saving…" : "Save schedule"}
                </button>
                {scheduleStatus ? (
                  <span className={`ds-lvl-status ${scheduleStatus.kind}`} role={scheduleStatus.kind === "error" ? "alert" : "status"}>
                    {scheduleStatus.text}
                  </span>
                ) : null}
              </div>
              <div className="ds-lvl-foot">
                <button type="button" className="ds-btn" onClick={() => void createNow()} disabled={creating}>
                  {creating ? "Taking snapshot…" : "Back up now"}
                </button>
                {createStatus ? (
                  <span className={`ds-lvl-status ${createStatus.kind}`} role={createStatus.kind === "error" ? "alert" : "status"}>
                    {createStatus.text}
                  </span>
                ) : null}
              </div>
            </section>

            <section className="ds-card" aria-label="What a snapshot holds">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">What a snapshot holds</h3>
                  <div className="ds-card-sub">Restore rebuilds structure — it never replays history</div>
                </div>
              </div>
              <ul className="ds-bak-holds">
                <li>Channels &amp; categories</li>
                <li>Roles &amp; permissions</li>
                <li>Server settings</li>
                <li>Dank Shield configuration</li>
              </ul>
              <p className="ds-lvl-note">Messages are never copied.</p>
              <div className="ds-ver-locked-row">
                <span className="ds-toggle-copy">
                  <span className="ds-toggle-label">Last restore</span>
                  <span className="ds-toggle-hint">
                    {lastRestore
                      ? `${fmtDate(lastRestore.finishedAt || lastRestore.startedAt)} — snapshot #${lastRestore.backupId}${
                          lastRestore.failure ? ` · ${lastRestore.failure}` : ""
                        }`
                      : "No restore has run from a snapshot on this server yet."}
                  </span>
                </span>
                {lastRestore?.status ? (
                  <span className={`ds-tag ${lastRestore.status === "completed" ? "on" : "danger"}`}>
                    {lastRestore.status === "completed" ? "Passed" : lastRestore.status}
                  </span>
                ) : null}
              </div>
            </section>
          </div>

          <section className="ds-card ds-bak-list" aria-label="Snapshots">
            <div className="ds-card-head">
              <div>
                <h3 className="ds-card-title">Snapshots</h3>
                <div className="ds-card-sub">
                  {snapshot.backups.length} saved · restore always shows its plan first
                </div>
              </div>
            </div>
            {rowStatus ? (
              <p className={`ds-lvl-status ${rowStatus.kind}`} role={rowStatus.kind === "error" ? "alert" : "status"}>
                {rowStatus.text}
              </p>
            ) : null}
            {!snapshot.backupsAvailable ? (
              <>
                <p className="ds-empty-note">
                  <strong>The backup store isn&apos;t reachable right now.</strong> The bot couldn&apos;t read
                  its snapshot store this time — the schedule above is unaffected.
                </p>
                <div className="ds-lvl-foot">
                  <button type="button" className="ds-btn" onClick={() => void load()}>
                    Retry
                  </button>
                </div>
              </>
            ) : snapshot.backups.length === 0 ? (
              <p className="ds-empty-note">
                <strong>No snapshots yet.</strong> “Back up now” takes the first one — roles, channels, and
                settings, ready to restore from.
              </p>
            ) : (
              <>
                <div className="ds-only-desktop">
                  <table className="ds-bak-table">
                    <thead>
                      <tr>
                        <th>Snapshot</th>
                        <th>Size</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.backups.map((backup) => (
                        <tr key={backup.backupId}>
                          <td>
                            <span className="ds-bak-name">{backupTitle(backup)}</span>
                            <span className="ds-bak-sub">
                              {fmtDate(backup.createdAt)}
                              {backup.pinned ? " · Pinned" : ""}
                              {backup.createdBy ? ` · by ${backup.createdBy}` : ""}
                            </span>
                          </td>
                          <td>{fmtBytes(backup.snapshotBytes)}</td>
                          <td>
                            <span className="ds-bak-actions">
                              <button type="button" className="ds-btn small" onClick={() => void openPlan(backup)}>
                                Restore…
                              </button>
                              <button
                                type="button"
                                className="ds-btn small"
                                disabled={busyBackup === `pin:${backup.backupId}`}
                                onClick={() => void togglePin(backup)}
                              >
                                {backup.pinned ? "Unpin" : "Pin"}
                              </button>
                              <button
                                type="button"
                                className="ds-btn small danger"
                                disabled={!canManage}
                                title={canManage ? undefined : "Manager only"}
                                onClick={() => setDeleteTarget(backup)}
                              >
                                Delete
                              </button>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="ds-only-mobile">
                  {snapshot.backups.map((backup) => (
                    <div key={backup.backupId} className="ds-bak-card">
                      <span className="ds-bak-name">{backupTitle(backup)}</span>
                      <span className="ds-bak-sub">
                        {fmtDate(backup.createdAt)} · {fmtBytes(backup.snapshotBytes)}
                        {backup.pinned ? " · Pinned" : ""}
                      </span>
                      <span className="ds-bak-actions">
                        <button type="button" className="ds-btn small" onClick={() => void openPlan(backup)}>
                          Restore…
                        </button>
                        <button
                          type="button"
                          className="ds-btn small"
                          disabled={busyBackup === `pin:${backup.backupId}`}
                          onClick={() => void togglePin(backup)}
                        >
                          {backup.pinned ? "Unpin" : "Pin"}
                        </button>
                        <button
                          type="button"
                          className="ds-btn small danger"
                          disabled={!canManage}
                          title={canManage ? undefined : "Manager only"}
                          onClick={() => setDeleteTarget(backup)}
                        >
                          Delete
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {planDialog ? (
        <div
          className="ds-dialog-scrim"
          onClick={() => {
            if (planDialog.phase !== "running") setPlanDialog(null);
          }}
        >
          <div
            className="ds-dialog ds-bak-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ds-bak-title"
            onClick={(event) => event.stopPropagation()}
          >
            {planDialog.phase === "loading" ? (
              <>
                <h2 id="ds-bak-title">Building the restore plan…</h2>
                <p>
                  The bot is comparing “{backupTitle(planDialog.backup)}” against the server as it stands now.
                  Nothing changes during a plan.
                </p>
              </>
            ) : planDialog.phase === "error" ? (
              <>
                <h2 id="ds-bak-title">Restore didn&apos;t run</h2>
                <p className="ds-dialog-error">{planDialog.error}</p>
                <div className="ds-dialog-actions">
                  <button type="button" className="ds-btn" onClick={() => setPlanDialog(null)}>
                    Close
                  </button>
                </div>
              </>
            ) : planDialog.phase === "running" ? (
              <>
                <h2 id="ds-bak-title">Restoring…</h2>
                <p>
                  <span className="ds-pulse-dot" /> The bot is applying the plan and took a safety snapshot
                  first. This can take a few minutes — keep this open, or check the server in Discord.
                </p>
              </>
            ) : planDialog.phase === "done" ? (
              <>
                <h2 id="ds-bak-title">
                  {planDialog.execute?.status === "ok" ? "Restore finished" : "Restore didn't finish"}
                </h2>
                {planDialog.execute?.status === "ok" && planDialog.execute.result ? (
                  <p>
                    {planDialog.execute.result.applied} changes applied
                    {planDialog.execute.result.deleted ? `, ${planDialog.execute.result.deleted} deleted` : ""}
                    {planDialog.execute.result.skippedDeletes
                      ? `, ${planDialog.execute.result.skippedDeletes} deletes skipped (not confirmed)`
                      : ""}
                    {planDialog.execute.result.residual ? `, ${planDialog.execute.result.residual} left over` : ""}.
                    {planDialog.execute.result.preRestoreBackupId
                      ? ` A safety snapshot (#${planDialog.execute.result.preRestoreBackupId}) was taken first, so this restore can itself be undone.`
                      : ""}
                  </p>
                ) : (
                  <p className="ds-dialog-error">
                    {planDialog.execute?.detail ||
                      planDialog.execute?.result?.failure ||
                      (planDialog.execute?.status === "pro_required"
                        ? "Restoring backups is a Dank Shield Pro action on this server."
                        : "The restore could not run.")}
                  </p>
                )}
                <div className="ds-dialog-actions">
                  <button type="button" className="ds-btn primary" onClick={() => setPlanDialog(null)}>
                    Done
                  </button>
                </div>
              </>
            ) : planDialog.plan ? (
              <>
                <h2 id="ds-bak-title">Restore “{backupTitle(planDialog.backup)}”?</h2>
                <p>
                  Plan first — this is exactly what the bot would change. Nothing has happened yet.
                </p>
                <div className="ds-bak-plan-counts">
                  <span className="ds-tag on">{planDialog.plan.counts.creates} to create</span>
                  <span className="ds-tag">{planDialog.plan.counts.updates} to update</span>
                  <span className="ds-tag">{planDialog.plan.counts.skips} unchanged</span>
                  {planDialog.plan.counts.blocked ? (
                    <span className="ds-tag danger">{planDialog.plan.counts.blocked} blocked</span>
                  ) : null}
                  {planDialog.plan.counts.deleteCandidates ? (
                    <span className="ds-tag danger">
                      {planDialog.plan.counts.deleteCandidates} not in the snapshot
                    </span>
                  ) : null}
                </div>
                {planDialog.plan.preflightErrors.length ? (
                  <p className="ds-dialog-error">
                    Preflight blocked this restore: {planDialog.plan.preflightErrors.join(" ")}
                  </p>
                ) : null}
                {planDialog.plan.counts.blockedReasons.length ? (
                  <p className="ds-lvl-note">{planDialog.plan.counts.blockedReasons.join(" ")}</p>
                ) : null}
                {planDialog.plan.counts.settingChanges.length ? (
                  <p className="ds-lvl-note">
                    Settings that would change: {planDialog.plan.counts.settingChanges.join(", ")}
                  </p>
                ) : null}
                <ul className="ds-bak-plan-items">
                  {planDialog.plan.items.slice(0, 60).map((item, index) => (
                    <li key={`${item.kind}-${item.key}-${index}`}>
                      <span className={`ds-tag ${item.action === "blocked" ? "danger" : item.action === "create" ? "on" : ""}`}>
                        {item.action}
                      </span>{" "}
                      {item.kind}: {item.name || item.key}
                      {item.status && item.status !== item.action ? (
                        <span className="ds-bak-sub"> — {item.status}</span>
                      ) : null}
                    </li>
                  ))}
                  {planDialog.plan.items.length > 60 ? (
                    <li>…and {planDialog.plan.items.length - 60} more changes in the plan.</li>
                  ) : null}
                </ul>
                {planDialog.plan.counts.deleteCandidates > 0 ? (
                  <label className="ds-bak-delete-opt">
                    <input
                      type="checkbox"
                      checked={planDialog.deleteConfirmed}
                      onChange={(event) =>
                        setPlanDialog((prev) => (prev ? { ...prev, deleteConfirmed: event.target.checked } : prev))
                      }
                    />
                    Also delete the {planDialog.plan.counts.deleteCandidates} item(s) that exist now but
                    aren&apos;t in this snapshot. Off by default — the bot only deletes with this on.
                  </label>
                ) : null}
                {!canManage ? (
                  <p className="ds-hint">Restoring a backup is manager-only — someone with the Manage Server permission has to run it. You can still review the plan.</p>
                ) : null}
                <div className="ds-dialog-actions">
                  <button type="button" className="ds-btn" onClick={() => setPlanDialog(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="ds-btn danger"
                    disabled={!canManage || planDialog.plan.preflightErrors.length > 0}
                    title={canManage ? undefined : "Manager only"}
                    onClick={() => void runExecute(planDialog)}
                  >
                    Restore this snapshot
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <div className="ds-dialog-scrim" onClick={() => !deleting && setDeleteTarget(null)}>
          <div
            className="ds-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ds-bak-delete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="ds-bak-delete-title">Delete this backup?</h2>
            <p>
              “{backupTitle(deleteTarget)}” — taken {fmtDate(deleteTarget.createdAt)}
              {deleteTarget.pinned ? ", currently pinned" : ""}. Deleting is permanent: this snapshot can never
              be restored from again. Nothing else is touched.
            </p>
            <div className="ds-dialog-actions">
              <button type="button" className="ds-btn" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Keep it
              </button>
              <button type="button" className="ds-btn danger" onClick={() => void confirmDelete()} disabled={deleting}>
                {deleting ? "Deleting…" : `Delete “${backupTitle(deleteTarget)}”`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
