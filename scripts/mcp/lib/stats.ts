export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// % change; null when there is no baseline to compare with.
export const pctChange = (current: number, previous: number): number | null =>
  previous === 0 ? null : round2(((current - previous) / previous) * 100);

export interface RankedRow {
  key: string;
  cost: number;
  pct_of_total: number | null;
  previous_cost: number;
  change_usd: number;
  change_pct: number | null;
}

export function rankGroups(current: Map<string, number>, previous: Map<string, number>, limit: number) {
  const total = [...current.values()].reduce((s, v) => s + v, 0);
  const sorted = [...current].sort((a, b) => b[1] - a[1]);
  const rows: RankedRow[] = sorted.slice(0, limit).map(([key, cost]) => {
    const prev = previous.get(key) ?? 0;
    return {
      key,
      cost: round2(cost),
      pct_of_total: total > 0 ? round2((cost / total) * 100) : null,
      previous_cost: round2(prev),
      change_usd: round2(cost - prev),
      change_pct: pctChange(cost, prev),
    };
  });
  const rest = sorted.slice(limit);
  return {
    total: round2(total),
    rows,
    omitted: { count: rest.length, cost: round2(rest.reduce((s, [, v]) => s + v, 0)) },
  };
}

export interface Mover {
  key: string;
  current: number;
  previous: number;
  change_usd: number;
  change_pct: number | null;
}

// Largest absolute increases and decreases between two periods. Moves under `minAbs` USD are noise.
export function topMovers(current: Map<string, number>, previous: Map<string, number>, limit: number, minAbs = 1) {
  const keys = new Set([...current.keys(), ...previous.keys()]);
  const all: Mover[] = [...keys].map((key) => {
    const c = current.get(key) ?? 0;
    const p = previous.get(key) ?? 0;
    return { key, current: round2(c), previous: round2(p), change_usd: round2(c - p), change_pct: pctChange(c, p) };
  });
  return {
    increases: all.filter((m) => m.change_usd >= minAbs).sort((a, b) => b.change_usd - a.change_usd).slice(0, limit),
    decreases: all.filter((m) => m.change_usd <= -minAbs).sort((a, b) => a.change_usd - b.change_usd).slice(0, limit),
  };
}

export interface TrendPoint {
  date: string;
  cost: number;
}

export function trendStats(points: TrendPoint[], spikeFactor = 1.5) {
  if (points.length === 0) return { total: 0, mean: 0, max: 0, max_date: null as string | null, min: 0, spike_days: [] as TrendPoint[], spike_days_count: 0 };
  const total = points.reduce((s, p) => s + p.cost, 0);
  const mean = total / points.length;
  const peak = points.reduce((a, b) => (b.cost > a.cost ? b : a));
  const low = points.reduce((a, b) => (b.cost < a.cost ? b : a));
  const spikes = mean > 0 ? points.filter((p) => p.cost > mean * spikeFactor).sort((a, b) => b.cost - a.cost) : [];
  return {
    total: round2(total),
    mean: round2(mean),
    max: round2(peak.cost),
    max_date: peak.date,
    min: round2(low.cost),
    spike_days: spikes.slice(0, 10).map((p) => ({ date: p.date, cost: round2(p.cost) })),
    spike_days_count: spikes.length,
  };
}

const kinds = [
  ["provisioned", /provisioned|model-?unit/i],
  ["batch", /batch/i],
  ["cache_read", /cache.*read|read.*cache/i],
  ["cache_write", /cache/i],
  ["output", /output/i],
  ["input", /input/i],
] as const;

// Bedrock usage types are free-form strings like "USE1-Nova-Pro-input-tokens"; classify by keyword.
export type BedrockCostKind = (typeof kinds)[number][0] | "other";
export const classifyBedrockUsageType = (usageType: string): BedrockCostKind => kinds.find(([, re]) => re.test(usageType))?.[0] ?? "other";
