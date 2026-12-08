import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getBedrockServices } from "../../../src/lib/aws";
import { fetchBedrockUsage } from "../../../src/lib/bedrockUsage";
import { cached, getCosts, serviceFilter, sumGroups, sumTotal } from "../lib/ce";
import { addDays, previousPeriod, resolvePeriod } from "../lib/period";
import { ok } from "../lib/result";
import { BedrockCostKind, classifyBedrockUsageType, pctChange, rankGroups, round2 } from "../lib/stats";
import { defineTool, periodShape } from "./define";

const usd = (n: number) => `$${round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MAX_USER_DAYS = 31; // per-user data comes from CloudWatch Logs / S3 and gets slow on long ranges

export function registerBedrockTools(server: McpServer) {
  defineTool(
    server,
    "get_bedrock_usage",
    {
      title: "Bedrock usage",
      description:
        "Amazon Bedrock cost for a period, split by MODEL (Cost Explorer's per-model Bedrock service names), USAGE_TYPE or REGION, with change vs the previous equal-length period. Also splits cost into input / output / cache / batch / provisioned-throughput from usage types, and (optionally) lists the top users from the dashboard's CloudWatch Logs + S3 usage logic.",
      inputSchema: {
        ...periodShape,
        group_by: z.enum(["MODEL", "USAGE_TYPE", "REGION"]).default("MODEL"),
        limit: z.number().int().min(1).max(30).default(12),
        include_users: z.boolean().default(true).describe(`Add top users by cost (same logic as the dashboard's /bedrock page). Skipped for periods over ${MAX_USER_DAYS} days.`),
      },
    },
    async ({ start, end, group_by, limit, include_users }) => {
      const period = resolvePeriod(start, end);
      const prev = previousPeriod(period);
      // Bedrock cost sits under several SERVICE names; discover them over the widest range we query.
      const services = await cached("BedrockServices", { s: prev.start, e: period.end }, () => getBedrockServices(prev.start, period.end));
      const filter = serviceFilter(services);
      const dimension = group_by === "MODEL" ? "SERVICE" : group_by;
      const q = (p: { start: string; end: string }, groupBy: string) => getCosts({ start: p.start, end: p.end, granularity: "MONTHLY", groupBy, filter });

      const [cur, before, curTypes] = await Promise.all([
        q(period, dimension),
        q(prev, dimension),
        dimension === "USAGE_TYPE" ? Promise.resolve(null) : q(period, "USAGE_TYPE"),
      ]);
      const total = sumTotal(cur);
      const prevTotal = sumTotal(before);
      const ranked = rankGroups(sumGroups(cur), sumGroups(before), limit);

      const kinds: Record<BedrockCostKind, number> = { input: 0, output: 0, cache_read: 0, cache_write: 0, batch: 0, provisioned: 0, other: 0 };
      for (const [usageType, cost] of sumGroups(curTypes ?? cur)) kinds[classifyBedrockUsageType(usageType)] += cost;

      let users: Record<string, unknown> | undefined;
      if (include_users) {
        if (period.days > MAX_USER_DAYS) {
          users = { skipped: `Period is ${period.days} days; per-user data is limited to ${MAX_USER_DAYS}.` };
        } else {
          try {
            // fetchBedrockUsage takes an inclusive end date; ours is exclusive.
            const usage = await cached("BedrockUsers", { s: period.start, e: period.end }, () => fetchBedrockUsage(period.start, addDays(period.end, -1)));
            users = {
              cost_mode: usage.cost_mode,
              total_cost: round2(usage.summary.totals.cost),
              ce_actual_total: usage.ce_actual_total === null ? null : round2(usage.ce_actual_total),
              total_calls: usage.summary.totals.calls,
              top_users: usage.summary.by_user.slice(0, 10).map((u) => ({
                user: u.user,
                access: u.access,
                cost: round2(u.cost),
                calls: u.calls,
                input_tokens: u.input_tokens,
                output_tokens: u.output_tokens,
                cache_read_tokens: u.cache_read_tokens,
                cache_write_tokens: u.cache_write_tokens,
              })),
              users_not_shown: Math.max(0, usage.summary.by_user.length - 10),
            };
          } catch (err) {
            users = { unavailable: `Per-user usage could not be loaded: ${(err as Error).message}` };
          }
        }
      }

      const top = ranked.rows[0];
      return ok(
        total > 0
          ? `Bedrock cost ${usd(total)} (${pctChange(total, prevTotal) === null ? "no prior spend" : `${pctChange(total, prevTotal)! >= 0 ? "+" : ""}${pctChange(total, prevTotal)}% vs previous period`}); largest ${group_by.toLowerCase()}: ${top?.key} at ${usd(top?.cost ?? 0)}.`
          : `No Bedrock cost found in ${period.start}..${period.end}.`,
        {
          currency: "USD",
          period,
          bedrock_services: services,
          total_cost: round2(total),
          previous_period: { start: prev.start, end: prev.end, total_cost: round2(prevTotal) },
          group_by,
          rows: ranked.rows,
          omitted: ranked.omitted,
          cost_by_kind: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, round2(v)])),
          cost_by_kind_note: "Derived by keyword from usage-type names; 'other' holds anything unrecognised.",
          users,
        },
      );
    },
  );
}
