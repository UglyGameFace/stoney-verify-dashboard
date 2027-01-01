"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ANALYTICS_WINDOWS,
  type AnalyticsSnapshot,
  type AnalyticsWindow,
} from "@/lib/analyticsLive";

// The revamped Analytics page (Slice 3), built to the owner-approved
// mockup. Desktop: window chips + Export CSV, four KPI cards, message
// volume beside the full 7-day x 2-hour heatmap, then Top channels and
// Growth. Phone: abbreviated chips, the same KPIs in 2x2, volume, the
// heatmap collapsed to its one line that matters, three top channels,
// full-width Export CSV. Every number comes from the bot's own
// analytics aggregates via the analytics_snapshot bot command — the
// old "Server Stats" counters page is gone.

type LoadState = "loading" | "ready" | "empty" | "unavailable";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function fmtVoice(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours >= 100) return `${fmt(hours)}h`;
  if (hours) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  return `${total}m`;
}

function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h < 12 ? "am" : "pm";
  return `${h % 12 || 12}${suffix}`;
}

/** Aggregate the 7x24 grid into 7x12 two-hour blocks (mockup shape). */
function blocks12(heatmap: number[][]): number[][] {
  return WEEKDAYS.map((_, weekday) => {
    const row = Array.isArray(heatmap?.[weekday]) ? heatmap[weekday] : [];
    const blocks: number[] = [];
    for (let block = 0; block < 12; block += 1) {
      blocks.push((Number(row[block * 2]) || 0) + (Number(row[block * 2 + 1]) || 0));
    }
    return blocks;
  });
}

function busiestDeadest(heatmap: number[][]): { busiest: string; deadest: string } | null {
  const blocks = blocks12(heatmap);
  let best: { v: number; d: number; b: number } | null = null;
  let worst: { v: number; d: number; b: number } | null = null;
  blocks.forEach((row, d) => {
    row.forEach((v, b) => {
      if (!best || v > best.v) best = { v, d, b };
      if (!worst || v < worst.v) worst = { v, d, b };
    });
  });
  if (!best || (best as { v: number }).v <= 0 || !worst) return null;
  const label = (cell: { d: number; b: number }) =>
    `${WEEKDAYS[cell.d]}, ${hourLabel(cell.b * 2)}–${hourLabel(cell.b * 2 + 2)}`;
  return { busiest: label(best), deadest: label(worst) };
}

/** Bucket the daily series into at most `count` bars (7d stays daily). */
function bucketize<T extends { messages: number; joins: number; leaves: number }>(series: T[], count: number): T[] {
  if (series.length <= count) return series;
  const size = Math.ceil(series.length / count);
  const out: T[] = [];
  for (let i = 0; i < series.length; i += size) {
    const chunk = series.slice(i, i + size);
    out.push({
      ...chunk[0],
      messages: chunk.reduce((sum, row) => sum + row.messages, 0),
      joins: chunk.reduce((sum, row) => sum + row.joins, 0),
      leaves: chunk.reduce((sum, row) => sum + row.leaves, 0),
    });
  }
  return out;
}

export default function AnalyticsClient({ guildId }: { guildId: string }) {
  const [windowDays, setWindowDays] = useState<AnalyticsWindow>(30);
  const [state, setState] = useState<LoadState>("loading");
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    async (days: AnalyticsWindow) => {
      setState("loading");
      setError("");
      try {
        const res = await fetch(`/api/dashboard/analytics?days=${days}`, {
          cache: "no-store",
          credentials: "same-origin",
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          snapshot?: AnalyticsSnapshot;
        } | null;
        if (!res.ok || !json?.ok || !json.snapshot) {
          setError(json?.error || "The analytics snapshot could not be loaded.");
          setState("unavailable");
          return;
        }
        setSnapshot(json.snapshot);
        if (json.snapshot.status === "storage_unavailable") {
          setError("Analytics storage is not ready on the bot yet, so nothing is being counted right now.");
          setState("unavailable");
        } else if (json.snapshot.status === "empty") {
          setState("empty");
        } else {
          setState("ready");
        }
      } catch {
        setError("The analytics snapshot could not be loaded.");
        setState("unavailable");
      }
    },
    []
  );

  useEffect(() => {
    void load(windowDays);
  }, [load, windowDays]);

  const extremes = useMemo(
    () => (snapshot ? busiestDeadest(snapshot.heatmap) : null),
    [snapshot]
  );
  const volumeBars = useMemo(
    () => (snapshot ? bucketize(snapshot.series, windowDays === 7 ? 7 : 14) : []),
    [snapshot, windowDays]
  );
  const volumeMax = Math.max(1, ...volumeBars.map((bar) => bar.messages));
  const growthBars = useMemo(
    () => (snapshot ? bucketize(snapshot.series, 14) : []),
    [snapshot]
  );
  const growthMax = Math.max(1, ...growthBars.map((bar) => Math.max(bar.joins, bar.leaves)));

  const exportCsv = useCallback(() => {
    if (!snapshot?.csv) return;
    const blob = new Blob([snapshot.csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `dank-shield-analytics-${snapshot.windowDays}d.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [snapshot]);

  const chips = (
    <div className="ds-ana-chips" role="group" aria-label="Time window">
      {ANALYTICS_WINDOWS.map((days) => (
        <button
          key={days}
          type="button"
          className={`ds-ana-chip ${windowDays === days ? "on" : ""}`}
          aria-pressed={windowDays === days}
          onClick={() => setWindowDays(days)}
        >
          <span className="ds-only-desktop">{days === 365 ? "1 year" : `${days} days`}</span>
          <span className="ds-only-mobile">{days === 365 ? "1y" : `${days}d`}</span>
        </button>
      ))}
    </div>
  );

  const kpis = snapshot ? (
    <section className="ds-stats" aria-label="Headline numbers">
      <div className="ds-stat">
        <div className="ds-mono">Messages</div>
        <div className="ds-stat-value">{fmt(snapshot.kpis.messages)}</div>
        <div className="ds-stat-delta">Last {snapshot.windowDays} days</div>
      </div>
      <div className="ds-stat">
        <div className="ds-mono">New members</div>
        <div className="ds-stat-value">+{fmt(snapshot.kpis.joins)}</div>
        <div className="ds-stat-delta">
          {fmt(snapshot.kpis.leaves)} left · net {snapshot.kpis.netGrowth >= 0 ? "+" : ""}
          {fmt(snapshot.kpis.netGrowth)}
        </div>
      </div>
      <div className="ds-stat">
        <div className="ds-mono">Voice time</div>
        <div className="ds-stat-value">{fmtVoice(snapshot.kpis.voiceMinutes)}</div>
        <div className="ds-stat-delta">Across all voice channels</div>
      </div>
      <div className="ds-stat">
        <div className="ds-mono">Active members</div>
        <div className="ds-stat-value">{fmt(snapshot.kpis.activeMembers)}</div>
        <div className="ds-stat-delta">Posted or joined voice</div>
      </div>
    </section>
  ) : null;

  const volumeCard = (
    <section className="ds-card" aria-label="Message volume">
      <div className="ds-card-head">
        <div>
          <h3 className="ds-card-title">Message volume</h3>
          <div className="ds-card-sub">
            {windowDays === 7 ? "Per day" : "Per stretch of days"} · last {windowDays} days
          </div>
        </div>
      </div>
      <div className="ds-ana-bars" aria-hidden="true">
        {volumeBars.map((bar, index) => (
          <span
            key={index}
            className="ds-ana-bar"
            style={{ height: `${Math.max(4, Math.round((bar.messages / volumeMax) * 100))}%` }}
            title={`${bar.day}: ${fmt(bar.messages)} messages`}
          />
        ))}
      </div>
    </section>
  );

  const heatBlocks = snapshot ? blocks12(snapshot.heatmap) : [];
  const heatPeak = Math.max(1, ...heatBlocks.flat());
  const heatCard = (
    <section className="ds-card" aria-label="Activity heatmap">
      <div className="ds-card-head">
        <div>
          <h3 className="ds-card-title">When the server is awake</h3>
          <div className="ds-card-sub">Activity heat — rows are days, columns are 2-hour blocks (UTC)</div>
        </div>
      </div>
      <div className="ds-ana-heat" aria-hidden="true">
        {heatBlocks.map((row, weekday) => (
          <div key={weekday} className="ds-ana-heat-row">
            <span className="ds-ana-heat-day">{WEEKDAYS[weekday].slice(0, 3)}</span>
            {row.map((value, block) => {
              const opacity = value <= 0 ? 0.06 : 0.15 + 0.85 * (value / heatPeak);
              return (
                <span
                  key={block}
                  className="ds-ana-heat-cell"
                  style={{ background: "rgba(155, 227, 61, " + opacity + ")" }}
                  title={`${WEEKDAYS[weekday]} ${hourLabel(block * 2)}-${hourLabel(block * 2 + 2)}: ${fmt(value)} messages`}
                />
              );
            })}
          </div>
        ))}
      </div>
      {extremes ? (
        <p className="ds-ana-note">
          Busiest: {extremes.busiest}. Deadest: {extremes.deadest}.
        </p>
      ) : null}
    </section>
  );

  const channelRows = (limit: number) =>
    (snapshot?.topChannels || []).slice(0, limit).map((channel) => (
      <div key={channel.channelId} className="ds-ana-row">
        <span className="ds-ana-row-name">#{channel.name || `channel ${channel.channelId}`}</span>
        <span className="ds-ana-row-value">
          {channel.messages > 0 ? `${fmt(channel.messages)} msgs` : ""}
          {channel.messages > 0 && channel.voiceMinutes > 0 ? " · " : ""}
          {channel.voiceMinutes > 0 ? `${fmtVoice(channel.voiceMinutes)} voice` : ""}
          {channel.messages === 0 && channel.voiceMinutes === 0 ? "—" : ""}
        </span>
      </div>
    ));

  return (
    <div className="ds-ana">
      <div className="ds-page-head">
        <div className="ds-mono">Dashboard</div>
        <h1>Analytics</h1>
        <p>The bot&apos;s real numbers — not the old page&apos;s six protection counters wearing a stats costume.</p>
      </div>

      <div className="ds-ana-toolbar">
        {chips}
        <button
          type="button"
          className="ds-btn primary ds-ana-export ds-only-desktop"
          onClick={exportCsv}
          disabled={state !== "ready" || !snapshot?.csv}
        >
          Export CSV
        </button>
      </div>

      {state === "loading" ? (
        <p className="ds-landing-note" role="status">
          <span className="ds-pulse-dot" /> Asking the bot for the last {windowDays} days…
        </p>
      ) : null}

      {state === "unavailable" ? (
        <div className="ds-landing-error" role="alert">
          <p className="ds-landing-error-title">Analytics couldn&apos;t load</p>
          <p className="ds-landing-error-cause">{error}</p>
          <p className="ds-landing-error-cause">
            Nothing here is guessed — when the bot answers, this page shows its real counted numbers.
          </p>
          <div className="ds-landing-error-actions">
            <button type="button" className="ds-btn primary" onClick={() => void load(windowDays)}>
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {state === "empty" ? (
        <section className="ds-card" aria-label="No analytics yet">
          <div className="ds-card-head">
            <div>
              <h3 className="ds-card-title">Not enough data yet — check back tomorrow</h3>
              <div className="ds-card-sub">
                Analytics count messages, joins, leaves and voice minutes from when the feature went live —
                older activity is never backfilled or guessed. Once a day or two is counted, this page fills in.
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {state === "ready" && snapshot ? (
        <>
          {kpis}

          {/* desktop: volume beside heatmap, channels beside growth */}
          <div className="ds-ana-grid-main ds-only-desktop">
            {volumeCard}
            {heatCard}
          </div>
          <div className="ds-ana-grid-main ds-only-desktop">
            <section className="ds-card" aria-label="Top channels">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Top channels</h3>
                  <div className="ds-card-sub">Busiest first, last {windowDays} days</div>
                </div>
              </div>
              {channelRows(5)}
              {snapshot.topMembers.length ? (
                <>
                  <div className="ds-prot-divider" />
                  <div className="ds-card-sub">Top members</div>
                  {snapshot.topMembers.map((member) => (
                    <div key={member.userId} className="ds-ana-row">
                      <span className="ds-ana-row-name">{member.name || `member ${member.userId}`}</span>
                      <span className="ds-ana-row-value">{fmt(member.messages)} msgs</span>
                    </div>
                  ))}
                </>
              ) : null}
            </section>
            <section className="ds-card" aria-label="Growth">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Growth</h3>
                  <div className="ds-card-sub">Joins (lime) against leaves (dim)</div>
                </div>
              </div>
              <div className="ds-ana-bars growth" aria-hidden="true">
                {growthBars.map((bar, index) => (
                  <span key={index} className="ds-ana-bar-pair">
                    <span
                      className="ds-ana-bar join"
                      style={{ height: `${Math.max(4, Math.round((bar.joins / growthMax) * 100))}%` }}
                      title={`${bar.day}: ${fmt(bar.joins)} joined`}
                    />
                    <span
                      className="ds-ana-bar leave"
                      style={{ height: `${Math.max(4, Math.round((bar.leaves / growthMax) * 100))}%` }}
                      title={`${bar.day}: ${fmt(bar.leaves)} left`}
                    />
                  </span>
                ))}
              </div>
              <p className="ds-ana-note">
                Net {snapshot.kpis.netGrowth >= 0 ? "+" : ""}
                {fmt(snapshot.kpis.netGrowth)} members over the last {windowDays} days — {fmt(snapshot.kpis.joins)}{" "}
                joined, {fmt(snapshot.kpis.leaves)} left.
              </p>
            </section>
          </div>

          {/* phone: volume, the one line, three channels, export */}
          <div className="ds-ana-mobile ds-only-mobile">
            {volumeCard}
            {extremes ? (
              <section className="ds-card" aria-label="The one line that matters">
                <div className="ds-card-head">
                  <div>
                    <h3 className="ds-card-title">The one line that matters</h3>
                  </div>
                </div>
                <p className="ds-ana-note">
                  Busiest: {extremes.busiest}. Deadest: {extremes.deadest}. The full heatmap is on the desktop
                  Analytics page.
                </p>
              </section>
            ) : null}
            <section className="ds-card" aria-label="Top channels">
              <div className="ds-card-head">
                <div>
                  <h3 className="ds-card-title">Top channels</h3>
                  <div className="ds-card-sub">Last {windowDays} days</div>
                </div>
              </div>
              {channelRows(3)}
            </section>
            <button
              type="button"
              className="ds-btn primary block"
              onClick={exportCsv}
              disabled={!snapshot.csv}
            >
              Export CSV
            </button>
          </div>
        </>
      ) : null}

      <p className="ds-landing-note ds-ana-foot">
        Counted by the bot from when analytics went live — no backfill. Times are UTC. Server: {guildId}.
      </p>
    </div>
  );
}
