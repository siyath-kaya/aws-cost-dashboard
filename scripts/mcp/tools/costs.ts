import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { fetchAWSBilling, fetchAWSMonthlyComparison, fetchAWSTopServices } from "../../../src/lib/aws";
import { TOP_SERVICES_COUNT } from "../../../src/lib/types";
import { cached, getCosts, getForecast, parseGroupBy, serviceFilter, sumGroups, sumTotal } from "../lib/ce";
import { ToolInputError, firstOfMonth, firstOfNextMonth, fmt, isRealDate, previousPeriod, resolvePeriod } from "../lib/period";
import { ok } from "../lib/result";
import { pctChange, rankGroups, round2, topMovers, trendStats } from "../lib/stats";
import { dateField, defineTool, periodShape } from "./define";

const usd = (n: number) => `$${round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedPct = (p: number | null) => (p === null ? "n/a" : `${p >= 0 ? "+" : ""}${p}%`);

export function registerCostTools(server: McpServer) {
  defineTool(
    server,
    "get_cost_summary",
    {
      title: "Cost summary",
      description:
        "Headline AWS cost for a period: total, the previous equal-length period, change, the top 5 services, and (when the period reaches today) a forecast for the current month. All Bedrock and non-Bedrock cost included. Start here.",
      inputSchema: periodShape,
    },
    async ({ start, end }) => {
      const period = resolvePeriod(start, end);
      const prev = previousPeriod(period);
      const [cur, before] = await Promise.all([
        getCosts({ ...period, granularity: "MONTHLY", groupBy: "SERVICE" }),
        getCosts({ start: prev.start, end: prev.end, granularity: "MONTHLY", groupBy: "SERVICE" }),
      ]);
      const total = sumTotal(cur);
      const prevTotal = sumTotal(before);
      const ranked = rankGroups(sumGroups(cur), sumGroups(before), 5);

      const today = fmt(new Date());
      let currentMonth: Record<string, number | null> | undefined;
      if (period.end > today && period.start <= today) {
        const monthStart = firstOfMonth(today);
        const [mtd, forecast] = await Promise.all([
          monthStart < today ? getCosts({ start: monthStart, end: today, granularity: "MONTHLY" }) : Promise.resolve([]),
          getForecast(today, firstOfNextMonth(today)),
        ]);
        const toDate = sumTotal(mtd);
        currentMonth = {
          cost_to_date: round2(toDate),
          forecast_remaining: forecast === null ? null : round2(forecast),
          projected_month_total: forecast === null ? null : round2(toDate + forecast),
        };
      }

      const change = total - prevTotal;
      return ok(
        `${usd(total)} from ${period.start} to ${period.end} (exclusive, ${period.days} days), ${signedPct(pctChange(total, prevTotal))} vs ${usd(prevTotal)} in the previous ${prev.days} days.`,
        {
          currency: "USD",
          period,
          total_cost: round2(total),
          previous_period: { start: prev.start, end: prev.end, total_cost: round2(prevTotal) },
          change_usd: round2(change),
          change_pct: pctChange(total, prevTotal),
          current_month: currentMonth,
          top_services: ranked.rows,
          period_note: period.end > today ? "Period extends past today; the latest days have no data yet, so the change vs the previous period is understated." : undefined,
        },
      );
    },
  );

  defineTool(
    server,
    "get_cost_breakdown",
    {
      title: "Cost breakdown",
      description:
        "Ranked cost by one dimension (SERVICE, REGION, LINKED_ACCOUNT, USAGE_TYPE or TAG:<key>), each row with share of total and change vs the previous equal-length period. Optionally restrict to one exact SERVICE name (as shown by group_by=SERVICE).",
      inputSchema: {
        ...periodShape,
        group_by: z.string().describe("SERVICE | REGION | LINKED_ACCOUNT | USAGE_TYPE | TAG:<key>"),
        service: z.string().optional().describe('Exact Cost Explorer service name to filter on, e.g. "Amazon Elastic Compute Cloud - Compute"'),
        limit: z.number().int().min(1).max(50).default(15),
      },
    },
    async ({ start, end, group_by, service, limit }) => {
      parseGroupBy(group_by); // validate early
      const period = resolvePeriod(start, end);
      const prev = previousPeriod(period);
      const filter = service ? serviceFilter([service]) : undefined;
      const [cur, before] = await Promise.all([
        getCosts({ ...period, granularity: "MONTHLY", groupBy: group_by, filter }),
        getCosts({ start: prev.start, end: prev.end, granularity: "MONTHLY", groupBy: group_by, filter }),
      ]);
      const ranked = rankGroups(sumGroups(cur), sumGroups(before), limit);
      const top = ranked.rows[0];
      return ok(
        ranked.rows.length
          ? `${usd(ranked.total)} by ${group_by}${service ? ` for ${service}` : ""}; largest is ${top.key} at ${usd(top.cost)} (${top.pct_of_total}%).`
          : `No cost found by ${group_by}${service ? ` for "${service}" (check the exact service name)` : ""} in ${period.start}..${period.end}.`,
        { currency: "USD", period, group_by, service: service ?? null, total_cost: ranked.total, rows: ranked.rows, omitted: ranked.omitted },
      );
    },
  );

  defineTool(
    server,
    "get_cost_trend",
    {
      title: "Cost trend",
      description:
        "Cost over time (DAILY or MONTHLY) for the whole account or one exact service, with stats: mean, max and its date, and days above 1.5x the mean (spikes). Long daily ranges return stats and spike days instead of every point.",
      inputSchema: {
        ...periodShape,
        granularity: z.enum(["DAILY", "MONTHLY"]).default("DAILY"),
        service: z.string().optional().describe("Exact Cost Explorer service name to filter on"),
      },
    },
    async ({ start, end, granularity, service }) => {
      const period = resolvePeriod(start, end);
      const points = (await getCosts({ ...period, granularity, filter: service ? serviceFilter([service]) : undefined })).map((p) => ({
        date: p.start,
        cost: p.total,
      }));
      const stats = trendStats(points);
      const MAX_POINTS = 62;
      const tooMany = points.length > MAX_POINTS;
      return ok(
        points.length
          ? `${granularity} cost${service ? ` of ${service}` : ""}: mean ${usd(stats.mean)}, peak ${usd(stats.max)} on ${stats.max_date}, ${stats.spike_days_count} day(s) above 1.5x the mean.`
          : `No ${granularity.toLowerCase()} cost data${service ? ` for "${service}" (check the exact service name)` : ""} in ${period.start}..${period.end}.`,
        {
          currency: "USD",
          period,
          granularity,
          service: service ?? null,
          stats,
          points: tooMany ? undefined : points.map((p) => ({ date: p.date, cost: round2(p.cost) })),
          points_omitted: tooMany ? `${points.length} points exceed ${MAX_POINTS}; narrow the range or use MONTHLY to see them.` : undefined,
        },
      );
    },
  );

  defineTool(
    server,
    "get_top_movers",
    {
      title: "Top cost movers",
      description:
        "The largest cost increases and decreases (in USD) versus the previous equal-length period, by service or usage type. Moves under $1 are ignored.",
      inputSchema: {
        ...periodShape,
        group_by: z.enum(["SERVICE", "USAGE_TYPE"]).default("SERVICE"),
        limit: z.number().int().min(1).max(25).default(10),
      },
    },
    async ({ start, end, group_by, limit }) => {
      const period = resolvePeriod(start, end);
      const prev = previousPeriod(period);
      const [cur, before] = await Promise.all([
        getCosts({ ...period, granularity: "MONTHLY", groupBy: group_by }),
        getCosts({ start: prev.start, end: prev.end, granularity: "MONTHLY", groupBy: group_by }),
      ]);
      const movers = topMovers(sumGroups(cur), sumGroups(before), limit);
      const up = movers.increases[0];
      return ok(
        up ? `Biggest increase: ${up.key} ${up.change_usd >= 0 ? "+" : ""}${usd(up.change_usd)} (${signedPct(up.change_pct)}) vs the previous ${prev.days} days.` : "No increases of $1 or more vs the previous period.",
        { currency: "USD", period, previous_period: { start: prev.start, end: prev.end }, group_by, ...movers },
      );
    },
  );

  // Exactly what the dashboard's Infra Costs page shows, produced by the same functions, so Claude can check its numbers against the UI.
  defineTool(
    server,
    "get_dashboard_snapshot",
    {
      title: "Dashboard snapshot",
      description:
        `The exact figures shown on the dashboard's Infra Costs page for one billing day: the billing table (Infra vs Bedrock: previous day, selected day, cost so far this month, month forecast), the top ${TOP_SERVICES_COUNT} services with their daily history, and month-to-date vs 4-month average per service. Defaults to 2 days ago, like the UI.`,
      inputSchema: {
        date: dateField("Billing day, YYYY-MM-DD. Default: 2 days ago.").optional(),
        history_days: z.number().int().min(7).max(90).default(14).describe("Days of per-service history to include"),
      },
    },
    async ({ date, history_days }) => {
      const day = date ?? fmt(new Date(Date.now() - 2 * 86_400_000));
      if (!isRealDate(day)) throw new ToolInputError("date must be a real calendar date in YYYY-MM-DD format.");
      const [billing, services, monthly] = await cached("Snapshot", { day, history_days }, () =>
        Promise.all([fetchAWSBilling(day), fetchAWSTopServices(day, history_days, TOP_SERVICES_COUNT), fetchAWSMonthlyComparison(day)]),
      );
      const infra = billing.find((b) => b.platform === "AWS Infra");
      const bedrock = billing.find((b) => b.platform === "AWS Bedrock");
      const r = (n: number) => round2(n);
      return ok(
        `Billing day ${day}: Infra ${usd(infra?.billingDayCost ?? 0)}, Bedrock ${usd(bedrock?.billingDayCost ?? 0)}.`,
        {
          currency: "USD",
          date: day,
          billing: billing.map((b) => ({
            platform: b.platform,
            previous_day: r(b.previousDayCost),
            selected_day: r(b.billingDayCost),
            month_to_date: r(b.monthToDateCost),
            month_forecast: r(b.currentMonthCost),
          })),
          top_services: services.map((s) => ({ service: s.service, cost_on_day: r(s.cost), daily_history: s.history.map((h) => r(h.cost)) })),
          month_to_date_vs_average: [monthly.total, ...monthly.services.sort((a, b) => b.current - a.current).slice(0, TOP_SERVICES_COUNT)].map((m) => ({
            service: m.service,
            current_month_to_date: r(m.current),
            average_previous_months: r(m.average),
            previous_months: m.months.map((x) => ({ month: x.month, cost: r(x.cost) })),
          })),
          note: "Bedrock is excluded from top_services and month_to_date_vs_average, as on the dashboard.",
        },
      );
    },
  );
}
