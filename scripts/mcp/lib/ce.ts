import { Expression, GetCostAndUsageCommand, GetCostForecastCommand } from "@aws-sdk/client-cost-explorer";
import { costExplorer } from "../../../src/lib/aws";
import { AwsCallError } from "./result";
import { ToolInputError } from "./period";

// Cost Explorer bills ~$0.01 per request, so every response is cached for the life of the server process,
// keyed by operation + parameters. Failed calls are not cached.
const cache = new Map<string, Promise<unknown>>();

export function cached<T>(operation: string, input: unknown, call: () => Promise<T>): Promise<T> {
  const key = `${operation}:${JSON.stringify(input)}`;
  const hit = cache.get(key);
  if (hit) return hit as Promise<T>;
  const p = call().catch((err) => {
    cache.delete(key);
    throw new AwsCallError(operation, err);
  });
  cache.set(key, p);
  return p;
}

export const clearCache = () => cache.clear();

// Follows NextPageToken until the API stops returning one.
export async function collectPages<R extends { NextPageToken?: string }>(fetchPage: (token?: string) => Promise<R>): Promise<R[]> {
  const pages: R[] = [];
  let token: string | undefined;
  do {
    const page = await fetchPage(token);
    pages.push(page);
    token = page.NextPageToken;
  } while (token);
  return pages;
}

// ── Cost and usage ──────────────────────────────────────────────────────────

export const GROUP_DIMENSIONS = ["SERVICE", "REGION", "LINKED_ACCOUNT", "USAGE_TYPE"] as const;

export function parseGroupBy(groupBy: string): { Type: "DIMENSION" | "TAG"; Key: string } {
  if (groupBy.startsWith("TAG:")) {
    const key = groupBy.slice(4).trim();
    if (!key) throw new ToolInputError("group_by 'TAG:<key>' needs a tag key, e.g. TAG:team");
    return { Type: "TAG", Key: key };
  }
  if ((GROUP_DIMENSIONS as readonly string[]).includes(groupBy)) return { Type: "DIMENSION", Key: groupBy };
  throw new ToolInputError(`group_by must be one of ${GROUP_DIMENSIONS.join(", ")} or TAG:<key>`);
}

export interface CostPoint {
  start: string;
  total: number;
  groups: Map<string, number>;
}

interface CeResult {
  TimePeriod?: { Start?: string };
  Total?: Record<string, { Amount?: string } | undefined>;
  Groups?: { Keys?: string[]; Metrics?: Record<string, { Amount?: string } | undefined> }[];
}

const amount = (m?: { Amount?: string }) => parseFloat(m?.Amount ?? "0") || 0;

// Pure: turn ResultsByTime pages into one CostPoint per period. Pages for the same period are merged.
// With a group-by the total is the sum of the groups; tag keys arrive as "key$value".
export function parseResults(pages: CeResult[][], groupBy?: { Type: string; Key: string }): CostPoint[] {
  const byStart = new Map<string, CostPoint>();
  for (const results of pages) {
    for (const r of results) {
      const start = r.TimePeriod?.Start;
      if (!start) continue;
      const point = byStart.get(start) ?? { start, total: 0, groups: new Map<string, number>() };
      if (r.Groups?.length) {
        for (const g of r.Groups) {
          let key = g.Keys?.[0] ?? "(none)";
          if (groupBy?.Type === "TAG") key = key.slice(groupBy.Key.length + 1) || "(untagged)";
          const v = amount(g.Metrics?.UnblendedCost);
          point.groups.set(key, (point.groups.get(key) ?? 0) + v);
          point.total += v;
        }
      } else {
        point.total += amount(r.Total?.UnblendedCost);
      }
      byStart.set(start, point);
    }
  }
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export const sumGroups = (points: CostPoint[]) => {
  const out = new Map<string, number>();
  for (const p of points) for (const [k, v] of p.groups) out.set(k, (out.get(k) ?? 0) + v);
  return out;
};
export const sumTotal = (points: CostPoint[]) => points.reduce((s, p) => s + p.total, 0);

export interface CostQuery {
  start: string;
  end: string; // exclusive
  granularity: "DAILY" | "MONTHLY";
  groupBy?: string;
  filter?: Expression;
}

// Same metric (UnblendedCost) and same API as the dashboard, so numbers match the UI.
export async function getCosts(q: CostQuery): Promise<CostPoint[]> {
  const GroupBy = q.groupBy ? [parseGroupBy(q.groupBy)] : undefined;
  const base = {
    TimePeriod: { Start: q.start, End: q.end },
    Granularity: q.granularity,
    Metrics: ["UnblendedCost"],
    GroupBy,
    Filter: q.filter,
  };
  const pages = await collectPages((token) =>
    cached("GetCostAndUsage", { ...base, token }, () =>
      costExplorer.send(new GetCostAndUsageCommand({ ...base, NextPageToken: token }))
    )
  );
  return parseResults(pages.map((p) => p.ResultsByTime ?? []), GroupBy?.[0]);
}

export const serviceFilter = (services: string[]): Expression => ({ Dimensions: { Key: "SERVICE", Values: services } });

// Forecast for the rest of the month. null when Cost Explorer can't produce one (e.g. too little history).
export async function getForecast(start: string, end: string): Promise<number | null> {
  const input = { TimePeriod: { Start: start, End: end }, Metric: "UNBLENDED_COST", Granularity: "MONTHLY" } as const;
  try {
    const r = await cached("GetCostForecast", input, () => costExplorer.send(new GetCostForecastCommand(input)));
    return parseFloat(r.Total?.Amount ?? "") || 0;
  } catch (err) {
    if (((err as AwsCallError).cause as { name?: string } | undefined)?.name === "DataUnavailableException") return null;
    throw err;
  }
}
