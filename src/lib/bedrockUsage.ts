import { gunzipSync } from "node:zlib";
import {
  CloudWatchLogsClient,
  GetQueryResultsCommand,
  StartQueryCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { GetCostAndUsageCommand } from "@aws-sdk/client-cost-explorer";
import { IAMClient, ListUserTagsCommand } from "@aws-sdk/client-iam";
import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { getBedrockServices, costExplorer } from "./aws";
import { BedrockMetrics, BedrockUsage, BedrockUserUsage } from "./types";

// ── Config ────────────────────────────────────────────────────────────────────
const REGION = "us-east-1";
const LOG_GROUP = "bedrock_logs";
const S3_BUCKET = "kaya-billing-exports";
const S3_PREFIX = "bedrock_usage_tracking";
const CW_RETENTION_DAYS = 30; // days at or after (today - 29) are read from CloudWatch, older from S3
const DAY_CONCURRENCY = 8;
const S3_OBJECT_CONCURRENCY = 16;
const CW_POLL_MS = 2000;

const API_KEY_USER_PREFIX = "BedrockAPIKey";
const API_KEY_OWNER_TAGS = new Set(["owner", "user", "username", "team-member", "createdby"]);
const ACCESS_IAM_USER = "IAM User";
const ACCESS_ROLE = "Assumed Role / SSO";
const ACCESS_API_KEY = "Bedrock API Key";

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const cw = new CloudWatchLogsClient({ region: REGION });
const s3 = new S3Client({ region: REGION });
const sts = new STSClient({ region: REGION });
const iam = new IAMClient({ region: REGION });

// ── Types ─────────────────────────────────────────────────────────────────────
interface UsageRow {
  arn: string;
  modelId: string;
  calls: number;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

// ── Model helpers ─────────────────────────────────────────────────────────────
const has = (s: string, ...needles: string[]) => needles.some((n) => s.includes(n));

function modelFamily(modelId: string): string {
  const m = modelId.toLowerCase();
  if (has(m, "opus-4-8", "opus_4_8")) return "opus48";
  if (has(m, "opus-5", "opus_5")) return "opus5";
  if (has(m, "opus-4-5", "opus_4_5")) return "opus45";
  if (has(m, "opus-4-1", "opus_4_1")) return "opus41";
  if (m.includes("opus")) return "opus46";
  if (has(m, "sonnet-5-5", "sonnet_5_5", "sonnet-5.5", "sonnet_5.5")) return "sonnet55";
  if (m.includes("sonnet") && m.includes("5") && !m.includes("4")) return "sonnet5";
  if (m.includes("sonnet") && has(m, "4-6", "4.6")) return "sonnet46";
  if (m.includes("sonnet") && has(m, "4-5", "4.5")) return "sonnet45";
  if (m.includes("sonnet")) return "sonnet46";
  if (m.includes("haiku")) return "haiku";
  return "other";
}

function ceServiceToFamily(service: string): string {
  const s = service.toLowerCase();
  if (s.includes("opus") && has(s, "4.8", "4-8")) return "opus48";
  if (s.includes("opus") && s.includes("5") && !s.includes("4")) return "opus5";
  if (s.includes("opus") && has(s, "4.5", "4-5")) return "opus45";
  if (s.includes("opus") && has(s, "4.1", "4-1")) return "opus41";
  if (s.includes("opus")) return "opus46";
  if (s.includes("sonnet") && has(s, "5.5", "5-5")) return "sonnet55";
  if (s.includes("sonnet") && s.includes("5") && !s.includes("4")) return "sonnet5";
  if (s.includes("sonnet") && has(s, "4.6", "4-6")) return "sonnet46";
  if (s.includes("sonnet") && has(s, "4.5", "4-5")) return "sonnet45";
  if (s.includes("sonnet")) return "sonnet46";
  if (s.includes("haiku")) return "haiku";
  return "other";
}

// List prices in USD per million tokens.
interface Pricing { inp: number; cw: number; cr: number; out: number }
function pricing(modelId: string): Pricing {
  const m = modelId.toLowerCase();
  if (m.includes("opus")) return { inp: 15, cw: 18.75, cr: 1.5, out: 75 };
  if (m.includes("sonnet")) return { inp: 3, cw: 3.75, cr: 0.3, out: 15 };
  if (m.includes("haiku")) return { inp: 0.8, cw: 1, cr: 0.08, out: 4 };
  return { inp: 1, cw: 1, cr: 0.1, out: 4 };
}

function rawCost(r: UsageRow): number {
  const p = pricing(r.modelId);
  return (r.input * p.inp + r.cacheWrite * p.cw + r.cacheRead * p.cr + r.output * p.out) / 1_000_000;
}

// ── Utilities ─────────────────────────────────────────────────────────────────
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isoDate = (d: Date) => d.toISOString().split("T")[0];
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

function daysInRange(from: string, to: string): string[] {
  const out: string[] = [];
  const end = new Date(`${to}T00:00:00Z`);
  for (let d = new Date(`${from}T00:00:00Z`); d <= end; d = addDays(d, 1)) out.push(isoDate(d));
  return out;
}

// ── CloudWatch Logs Insights (recent days) ────────────────────────────────────
const CW_QUERY = `stats
    count(*) as totalCalls,
    sum(input.inputTokenCount)           as totalInputTokens,
    sum(input.cacheWriteInputTokenCount) as totalCacheWriteTokens,
    sum(input.cacheReadInputTokenCount)  as totalCacheReadTokens,
    sum(output.outputTokenCount)         as totalOutputTokens
by identity.arn, modelId`;

// Returns null when the day is outside the log group's retention (caller falls back to S3).
async function fetchCloudWatchDay(day: string): Promise<UsageRow[] | null> {
  const startTime = Date.parse(`${day}T00:00:00Z`) / 1000;
  const endTime = Date.parse(`${day}T23:59:59Z`) / 1000;
  let queryId: string | undefined;
  try {
    ({ queryId } = await cw.send(
      new StartQueryCommand({
        logGroupName: LOG_GROUP,
        startTime,
        endTime,
        queryString: CW_QUERY,
        limit: 10000,
      })
    ));
  } catch (e) {
    const err = e as { name?: string; message?: string };
    const msg = (err.message ?? "").toLowerCase();
    if (err.name === "MalformedQueryException" && (msg.includes("retention") || msg.includes("creation time"))) {
      return null;
    }
    throw e;
  }
  for (;;) {
    const r = await cw.send(new GetQueryResultsCommand({ queryId }));
    if (r.status === "Complete") {
      return (r.results ?? []).map((row) => {
        const f = Object.fromEntries(row.map((x) => [x.field ?? "", x.value ?? ""]));
        return {
          arn: f["identity.arn"] || "unknown",
          modelId: f["modelId"] || "",
          calls: Number(f["totalCalls"] || 0),
          input: Number(f["totalInputTokens"] || 0),
          cacheWrite: Number(f["totalCacheWriteTokens"] || 0),
          cacheRead: Number(f["totalCacheReadTokens"] || 0),
          output: Number(f["totalOutputTokens"] || 0),
        };
      });
    }
    if (r.status === "Failed" || r.status === "Cancelled" || r.status === "Timeout") {
      throw new Error(`CloudWatch query ${queryId} ended with status ${r.status}`);
    }
    await sleep(CW_POLL_MS);
  }
}

// ── S3 invocation-log export (older days) ─────────────────────────────────────
let accountIdPromise: Promise<string> | undefined;
function getAccountId(): Promise<string> {
  accountIdPromise ??= sts
    .send(new GetCallerIdentityCommand({}))
    .then((r) => r.Account ?? "")
    .catch((e) => {
      accountIdPromise = undefined;
      throw e;
    });
  return accountIdPromise;
}

async function fetchS3Day(day: string): Promise<UsageRow[]> {
  const accountId = await getAccountId();
  const prefix = `${S3_PREFIX}/AWSLogs/${accountId}/BedrockModelInvocationLogs/${REGION}/${day.replaceAll("-", "/")}/`;

  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({ Bucket: S3_BUCKET, Prefix: prefix, ContinuationToken: token })
    );
    for (const obj of page.Contents ?? []) {
      if (obj.Key && !obj.Key.includes("/data/") && obj.Key.endsWith(".json.gz")) keys.push(obj.Key);
    }
    token = page.NextContinuationToken;
  } while (token);

  // Each object holds invocation records (one JSON document, possibly several newline-separated).
  const agg = new Map<string, UsageRow>();
  await mapLimit(keys, S3_OBJECT_CONCURRENCY, async (Key) => {
    const obj = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key }));
    const text = gunzipSync(await obj.Body!.transformToByteArray()).toString("utf-8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let rec: {
        identity?: { arn?: string };
        modelId?: string;
        input?: Record<string, number>;
        output?: Record<string, number>;
      };
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      const arn = rec.identity?.arn ?? "unknown";
      const modelId = rec.modelId ?? "";
      const k = `${arn}\u0000${modelId}`;
      const row = agg.get(k) ?? { arn, modelId, calls: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
      row.calls += 1;
      row.input += Number(rec.input?.inputTokenCount ?? 0);
      row.cacheRead += Number(rec.input?.cacheReadInputTokenCount ?? 0);
      row.cacheWrite += Number(rec.input?.cacheWriteInputTokenCount ?? 0);
      row.output += Number(rec.output?.outputTokenCount ?? 0);
      agg.set(k, row);
    }
  });
  return [...agg.values()];
}

async function fetchDayRows(day: string, cwCutoff: string): Promise<UsageRow[]> {
  if (day >= cwCutoff) {
    try {
      const rows = await fetchCloudWatchDay(day);
      if (rows) return rows;
    } catch {
      // fall through to S3
    }
  }
  return fetchS3Day(day);
}

// ── Identity ──────────────────────────────────────────────────────────────────
function classifyAccess(arn: string): string {
  const name = arn.split("/").pop() ?? "";
  if (name.startsWith(API_KEY_USER_PREFIX)) return ACCESS_API_KEY;
  if (arn.includes(":assumed-role/")) return ACCESS_ROLE;
  return ACCESS_IAM_USER;
}

// Bedrock API keys are IAM users named BedrockAPIKey-…; show the owner from a tag when present.
const ownerCache = new Map<string, Promise<string>>();
function resolveApiKeyOwner(identity: string): Promise<string> {
  let p = ownerCache.get(identity);
  if (!p) {
    p = iam
      .send(new ListUserTagsCommand({ UserName: identity }))
      .then((r) => {
        const tag = (r.Tags ?? []).find(
          (t) => API_KEY_OWNER_TAGS.has((t.Key ?? "").trim().toLowerCase()) && (t.Value ?? "").trim()
        );
        return tag?.Value?.trim() || identity;
      })
      .catch(() => identity);
    ownerCache.set(identity, p);
  }
  return p;
}

// ── Cost Explorer calibration ─────────────────────────────────────────────────
// Returns { day -> { family -> billed cost } } for the Bedrock services in the range.
async function fetchCostExplorer(from: string, to: string): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>();
  const end = isoDate(addDays(new Date(`${to}T00:00:00Z`), 1)); // CE end is exclusive
  try {
    const services = await getBedrockServices(from, end);
    let nextPageToken: string | undefined;
    do {
      const resp = await costExplorer.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: from, End: end },
          Granularity: "DAILY",
          Filter: { Dimensions: { Key: "SERVICE", Values: services } },
          GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
          Metrics: ["UnblendedCost"],
          NextPageToken: nextPageToken,
        })
      );
      for (const r of resp.ResultsByTime ?? []) {
        const day = r.TimePeriod?.Start;
        if (!day) continue;
        const fams = result.get(day) ?? new Map<string, number>();
        for (const g of r.Groups ?? []) {
          const fam = ceServiceToFamily(g.Keys?.[0] ?? "");
          fams.set(fam, (fams.get(fam) ?? 0) + parseFloat(g.Metrics?.UnblendedCost?.Amount ?? "0"));
        }
        result.set(day, fams);
      }
      nextPageToken = resp.NextPageToken;
    } while (nextPageToken);
  } catch (e) {
    console.warn("Bedrock: Cost Explorer lookup failed, using list-price costs:", e);
    return new Map();
  }
  return result;
}

// Per-family factor = billed cost / list-price estimate, so totals match the AWS bill.
function calibration(rows: UsageRow[], ceDay: Map<string, number>): Map<string, number> {
  const raw = new Map<string, number>();
  for (const r of rows) {
    const fam = modelFamily(r.modelId);
    raw.set(fam, (raw.get(fam) ?? 0) + rawCost(r));
  }
  return new Map([...raw].map(([fam, v]) => [fam, v ? (ceDay.get(fam) ?? 0) / v : 0]));
}

// ── Aggregation ───────────────────────────────────────────────────────────────
const emptyMetrics = (): BedrockMetrics => ({
  calls: 0,
  input_tokens: 0,
  output_tokens: 0,
  cache_write_tokens: 0,
  cache_read_tokens: 0,
  cost: 0,
});

function addTo(m: BedrockMetrics, r: UsageRow, cost: number) {
  m.calls += r.calls;
  m.input_tokens += r.input;
  m.output_tokens += r.output;
  m.cache_write_tokens += r.cacheWrite;
  m.cache_read_tokens += r.cacheRead;
  m.cost += cost;
}

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;
const rounded = (m: BedrockMetrics): BedrockMetrics => ({ ...m, cost: round4(m.cost) });

interface CostedRow extends UsageRow {
  user: string;
  access: string;
  cost: number;
}

function summarize(rows: CostedRow[]) {
  const totals = emptyMetrics();
  const byUser = new Map<string, BedrockUserUsage>();
  for (const r of rows) {
    addTo(totals, r, r.cost);
    const u = byUser.get(r.user) ?? { user: r.user, access: r.access, ...emptyMetrics() };
    addTo(u, r, r.cost);
    byUser.set(r.user, u);
  }
  return {
    totals: rounded(totals),
    by_user: [...byUser.values()].sort((a, b) => b.cost - a.cost).map((u) => ({ ...u, cost: round4(u.cost) })),
  };
}

// ── Public API ────────────────────────────────────────────────────────────────
// Bedrock usage per user for an inclusive date range, costed against Cost Explorer actuals.
export async function fetchBedrockUsage(from: string, to: string): Promise<BedrockUsage> {
  const days = daysInRange(from, to);
  const cwCutoff = isoDate(addDays(new Date(), -(CW_RETENTION_DAYS - 1)));

  const [rowsByDay, ce] = await Promise.all([
    mapLimit(days, DAY_CONCURRENCY, async (day) => {
      try {
        return await fetchDayRows(day, cwCutoff);
      } catch (e) {
        console.warn(`Bedrock: fetching ${day} failed`, e);
        return [] as UsageRow[];
      }
    }),
    fetchCostExplorer(from, to),
  ]);

  const dayResults: BedrockUsage["days"] = [];
  const allRows: CostedRow[] = [];
  let ceTotal = 0;
  let calibratedDays = 0;

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const ceDay = ce.get(day)?.size ? ce.get(day) : undefined;
    const factors = ceDay ? calibration(rowsByDay[i], ceDay) : undefined;
    if (ceDay) {
      calibratedDays++;
      for (const v of ceDay.values()) ceTotal += v;
    }
    const costed: CostedRow[] = await Promise.all(
      rowsByDay[i].map(async (r) => {
        const identity = r.arn.split("/").pop() ?? r.arn;
        const access = classifyAccess(r.arn);
        const user = access === ACCESS_API_KEY ? await resolveApiKeyOwner(identity) : identity;
        const factor = factors ? (factors.get(modelFamily(r.modelId)) ?? 1) : 1;
        return { ...r, user, access, cost: rawCost(r) * factor };
      })
    );
    allRows.push(...costed);
    dayResults.push({ date: day, totals: summarize(costed).totals });
  }

  return {
    start_date: from,
    end_date: to,
    num_days: days.length,
    cost_mode:
      calibratedDays === days.length ? "ce_calibrated" : calibratedDays ? "mixed" : "raw_list_price",
    ce_actual_total: calibratedDays ? round4(ceTotal) : null,
    summary: summarize(allRows),
    days: dayResults,
  };
}
