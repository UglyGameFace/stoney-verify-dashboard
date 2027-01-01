// Analytics snapshot types + normalization for the revamped Analytics
// page (Slice 3). The data path: the bot's analytics aggregates live in
// the bot's own Postgres (dank_analytics_daily / _hourly /
// _member_daily / _voice_daily), which this dashboard cannot read —
// its Supabase project is a different database. The page therefore
// queues an `analytics_snapshot` bot_command; the bot's worker builds
// the snapshot with the same summarize() math its /dank analytics
// panel uses and returns it as the command result. See
// app/api/dashboard/analytics/route.ts for the queue + wait.

export const ANALYTICS_WINDOWS = [7, 30, 90, 365] as const;
export type AnalyticsWindow = (typeof ANALYTICS_WINDOWS)[number];

export type AnalyticsDay = { day: string; messages: number; joins: number; leaves: number };

export type AnalyticsChannel = {
  channelId: string;
  name: string | null;
  messages: number;
  voiceMinutes: number;
};

export type AnalyticsMember = { userId: string; name: string | null; messages: number };

export type AnalyticsSnapshot = {
  status: "ok" | "empty" | "storage_unavailable";
  windowDays: number;
  daysWithData: number;
  kpis: {
    messages: number;
    joins: number;
    leaves: number;
    netGrowth: number;
    voiceMinutes: number;
    activeMembers: number;
  };
  series: AnalyticsDay[];
  /** 7 rows (Mon..Sun) x 24 hours of message counts, UTC. */
  heatmap: number[][];
  weekdays: string[];
  topChannels: AnalyticsChannel[];
  topMembers: AnalyticsMember[];
  csv: string;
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

/** Normalize a raw bot-command result into a snapshot (null = malformed). */
export function analyticsSnapshotFromResult(result: unknown): AnalyticsSnapshot | null {
  if (!isRecord(result)) return null;
  const status = clean(result.status);
  if (status !== "ok" && status !== "empty" && status !== "storage_unavailable") return null;
  const kpis = isRecord(result.kpis) ? result.kpis : {};
  const series = (Array.isArray(result.series) ? result.series : [])
    .filter(isRecord)
    .map((row) => ({
      day: clean(row.day),
      messages: num(row.messages),
      joins: num(row.joins),
      leaves: num(row.leaves),
    }))
    .filter((row) => row.day);
  const heatmap = (Array.isArray(result.heatmap) ? result.heatmap : []).map((row) =>
    Array.isArray(row) ? row.map((cell) => num(cell)) : []
  );
  const topChannels = (Array.isArray(result.top_channels) ? result.top_channels : [])
    .filter(isRecord)
    .map((row) => ({
      channelId: clean(row.channel_id),
      name: clean(row.name) || null,
      messages: num(row.messages),
      voiceMinutes: num(row.voice_minutes),
    }))
    .filter((row) => row.channelId);
  const topMembers = (Array.isArray(result.top_members) ? result.top_members : [])
    .filter(isRecord)
    .map((row) => ({
      userId: clean(row.user_id),
      name: clean(row.name) || null,
      messages: num(row.messages),
    }))
    .filter((row) => row.userId);
  return {
    status,
    windowDays: num(result.window_days) || 30,
    daysWithData: num(result.days_with_data),
    kpis: {
      messages: num(kpis.messages),
      joins: num(kpis.joins),
      leaves: num(kpis.leaves),
      netGrowth: num(kpis.net_growth),
      voiceMinutes: num(kpis.voice_minutes),
      activeMembers: num(kpis.active_members),
    },
    series,
    heatmap,
    weekdays: Array.isArray(result.weekdays) ? result.weekdays.map((d) => clean(d)).filter(Boolean) : [],
    topChannels,
    topMembers,
    csv: typeof result.csv === "string" ? result.csv : "",
  };
}
