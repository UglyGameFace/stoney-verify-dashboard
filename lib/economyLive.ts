// Economy snapshot/apply shapes for the dashboard, mirroring the bot's
// economy_dashboard module. The bot serializes settings through its own
// economy service payload, so the field names here are the service's —
// the normalizers only shape types, never reinterpret values.

export type EconomySettings = {
  enabled: boolean;
  currencyName: string;
  dailyAmount: number;
  earnAmount: number;
  payCap: number;
  payCooldownSeconds: number;
  weeklyAmount: number;
  workMinAmount: number;
  workMaxAmount: number;
  workCooldownSeconds: number;
  gamblingEnabled: boolean;
  maxBet: number;
};

export type EconomyBounds = {
  currencyNameMaxLength: number;
  dailyAmount: [number, number];
  earnAmount: [number, number];
  payCap: [number, number];
  payCooldownSeconds: [number, number];
  weeklyAmount: [number, number];
  workAmount: [number, number];
  workCooldownSeconds: [number, number];
  maxBet: [number, number];
};

export type EconomyLeaderRow = {
  rank: number;
  userId: string;
  name: string | null;
  balance: number;
};

export type EconomySnapshot = {
  status: string;
  settings: EconomySettings;
  bounds: EconomyBounds;
  balancesAvailable: boolean;
  totals: { accounts: number; circulation: number };
  leaderboard: EconomyLeaderRow[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function pair(value: unknown, fallback: [number, number]): [number, number] {
  if (Array.isArray(value) && value.length === 2) return [num(value[0]), num(value[1])];
  return fallback;
}

export function economySettingsFromRaw(raw: unknown): EconomySettings | null {
  if (!isRecord(raw)) return null;
  return {
    enabled: raw.enabled === true,
    currencyName: String(raw.currency_name || "coins"),
    dailyAmount: num(raw.daily_amount),
    earnAmount: num(raw.earn_amount),
    payCap: num(raw.pay_cap),
    payCooldownSeconds: num(raw.pay_cooldown_seconds),
    weeklyAmount: num(raw.weekly_amount),
    workMinAmount: num(raw.work_min_amount),
    workMaxAmount: num(raw.work_max_amount),
    workCooldownSeconds: num(raw.work_cooldown_seconds),
    gamblingEnabled: raw.gambling_enabled !== false,
    maxBet: num(raw.max_bet),
  };
}

function boundsFromRaw(raw: unknown): EconomyBounds {
  const b = isRecord(raw) ? raw : {};
  return {
    currencyNameMaxLength: num(b.currency_name_max_length, 24),
    dailyAmount: pair(b.daily_amount, [1, 100000]),
    earnAmount: pair(b.earn_amount, [1, 1000]),
    payCap: pair(b.pay_cap, [1, 100000]),
    payCooldownSeconds: pair(b.pay_cooldown_seconds, [0, 3600]),
    weeklyAmount: pair(b.weekly_amount, [1, 1000000]),
    workAmount: pair(b.work_amount, [1, 100000]),
    workCooldownSeconds: pair(b.work_cooldown_seconds, [0, 604800]),
    maxBet: pair(b.max_bet, [1, 1000000]),
  };
}

export function economySnapshotFromResult(result: unknown): EconomySnapshot | null {
  if (!isRecord(result)) return null;
  const settings = economySettingsFromRaw(result.settings);
  if (!settings) return null;
  const totals = isRecord(result.totals) ? result.totals : {};
  const leaderboard: EconomyLeaderRow[] = [];
  if (Array.isArray(result.leaderboard)) {
    for (const row of result.leaderboard) {
      if (!isRecord(row)) continue;
      leaderboard.push({
        rank: num(row.rank),
        userId: String(row.user_id || ""),
        name: typeof row.name === "string" && row.name ? row.name : null,
        balance: num(row.balance),
      });
    }
  }
  return {
    status: String(result.status || ""),
    settings,
    bounds: boundsFromRaw(result.bounds),
    balancesAvailable: result.balances_available === true,
    totals: { accounts: num(totals.accounts), circulation: num(totals.circulation) },
    leaderboard,
  };
}

export function economyApplyFromResult(result: unknown): {
  status: string;
  applied: string[];
  mismatches: string[];
  settings: EconomySettings | null;
} | null {
  if (!isRecord(result)) return null;
  return {
    status: String(result.status || ""),
    applied: Array.isArray(result.applied) ? result.applied.map(String) : [],
    mismatches: Array.isArray(result.mismatches) ? result.mismatches.map(String) : [],
    settings: economySettingsFromRaw(result.settings),
  };
}
