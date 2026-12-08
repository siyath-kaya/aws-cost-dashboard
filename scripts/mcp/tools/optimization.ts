import {
  GetAnomaliesCommand,
  GetReservationCoverageCommandInput,
  GetSavingsPlansCoverageCommandInput,
  GetReservationCoverageCommand,
  GetRightsizingRecommendationCommand,
  GetSavingsPlansCoverageCommand,
  GetSavingsPlansPurchaseRecommendationCommand,
} from "@aws-sdk/client-cost-explorer";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { costExplorer } from "../../../src/lib/aws";
import { cached, collectPages } from "../lib/ce";
import { ok } from "../lib/result";
import { resolvePeriod } from "../lib/period";
import { round2 } from "../lib/stats";
import { defineTool, periodShape } from "./define";

const usd = (n: number) => `$${round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (s?: string) => parseFloat(s ?? "") || 0;

export function registerOptimizationTools(server: McpServer) {
  defineTool(
    server,
    "get_rightsizing_recommendations",
    {
      title: "EC2 rightsizing recommendations",
      description:
        "AWS's EC2 rightsizing recommendations (terminate idle instances or move to a smaller type), largest estimated monthly saving first. Savings are AWS's own estimates.",
      inputSchema: {
        target: z.enum(["SAME_INSTANCE_FAMILY", "CROSS_INSTANCE_FAMILY"]).default("SAME_INSTANCE_FAMILY"),
        limit: z.number().int().min(1).max(50).default(20),
      },
    },
    async ({ target, limit }) => {
      const base = { Service: "AmazonEC2", PageSize: 100, Configuration: { RecommendationTarget: target, BenefitsConsidered: true } };
      const pages = await collectPages((token) =>
        cached("GetRightsizingRecommendation", { ...base, token }, () =>
          costExplorer.send(new GetRightsizingRecommendationCommand({ ...base, NextPageToken: token })),
        ),
      );
      const all = pages.flatMap((p) => p.RightsizingRecommendations ?? []).map((r) => {
        const cur = r.CurrentInstance;
        const ec2 = cur?.ResourceDetails?.EC2ResourceDetails;
        const util = cur?.ResourceUtilization?.EC2ResourceUtilization;
        const modify = r.ModifyRecommendationDetail?.TargetInstances?.[0];
        const savings = r.RightsizingType === "TERMINATE" ? num(r.TerminateRecommendationDetail?.EstimatedMonthlySavings) : num(modify?.EstimatedMonthlySavings);
        return {
          instance_id: cur?.ResourceId,
          name: cur?.Tags?.find((t) => t.Key === "Name")?.Values?.[0],
          region: ec2?.Region,
          current_type: ec2?.InstanceType,
          action: r.RightsizingType === "TERMINATE" ? "terminate" : "modify",
          recommended_type: modify?.ResourceDetails?.EC2ResourceDetails?.InstanceType,
          current_monthly_cost: round2(num(cur?.MonthlyCost)),
          estimated_monthly_savings: round2(savings),
          max_cpu_percent: util?.MaxCpuUtilizationPercentage ? round2(num(util.MaxCpuUtilizationPercentage)) : undefined,
          max_memory_percent: util?.MaxMemoryUtilizationPercentage ? round2(num(util.MaxMemoryUtilizationPercentage)) : undefined,
        };
      }).sort((a, b) => b.estimated_monthly_savings - a.estimated_monthly_savings);
      const totalSavings = all.reduce((s, r) => s + r.estimated_monthly_savings, 0);
      return ok(
        all.length ? `${all.length} EC2 rightsizing recommendation(s), about ${usd(totalSavings)}/month in estimated savings.` : "No EC2 rightsizing recommendations (rightsizing recommendations may need to be enabled in Cost Explorer preferences).",
        {
          currency: "USD",
          target,
          total_estimated_monthly_savings: round2(totalSavings),
          recommendations: all.slice(0, limit),
          omitted: Math.max(0, all.length - limit),
        },
      );
    },
  );

  defineTool(
    server,
    "get_savings_plan_coverage",
    {
      title: "Savings Plans coverage",
      description: "How much eligible spend is covered by Savings Plans, per service, and the on-demand spend left uncovered (the opportunity). Monthly granularity.",
      inputSchema: { ...periodShape, limit: z.number().int().min(1).max(30).default(10) },
    },
    async ({ start, end, limit }) => {
      const period = resolvePeriod(start, end);
      const base: GetSavingsPlansCoverageCommandInput = { TimePeriod: { Start: period.start, End: period.end }, Granularity: "MONTHLY", GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }], MaxResults: 100 };
      const pages = await collectPages((token) =>
        cached("GetSavingsPlansCoverage", { ...base, token }, () => costExplorer.send(new GetSavingsPlansCoverageCommand({ ...base, NextToken: token }))).then((r) => ({ ...r, NextPageToken: r.NextToken })),
      );
      const per = new Map<string, { covered: number; onDemand: number; total: number }>();
      for (const c of pages.flatMap((p) => p.SavingsPlansCoverages ?? [])) {
        const key = c.Attributes?.SERVICE ?? "(all)";
        const e = per.get(key) ?? { covered: 0, onDemand: 0, total: 0 };
        e.covered += num(c.Coverage?.SpendCoveredBySavingsPlans);
        e.onDemand += num(c.Coverage?.OnDemandCost);
        e.total += num(c.Coverage?.TotalCost);
        per.set(key, e);
      }
      const rows = [...per].map(([service, e]) => ({
        service,
        covered_spend: round2(e.covered),
        on_demand_uncovered: round2(e.onDemand),
        eligible_total: round2(e.total),
        coverage_pct: e.total > 0 ? round2((e.covered / e.total) * 100) : null,
      })).sort((a, b) => b.on_demand_uncovered - a.on_demand_uncovered);
      const t = rows.reduce((s, r) => ({ covered: s.covered + r.covered_spend, uncovered: s.uncovered + r.on_demand_uncovered, total: s.total + r.eligible_total }), { covered: 0, uncovered: 0, total: 0 });
      const pct = t.total > 0 ? round2((t.covered / t.total) * 100) : null;
      return ok(
        rows.length ? `Savings Plans cover ${pct}% of eligible spend; ${usd(t.uncovered)} ran on-demand in ${period.start}..${period.end}.` : "No Savings Plans coverage data for this period.",
        { currency: "USD", period, coverage_pct: pct, covered_spend: round2(t.covered), on_demand_uncovered: round2(t.uncovered), by_service: rows.slice(0, limit), omitted: Math.max(0, rows.length - limit) },
      );
    },
  );

  defineTool(
    server,
    "get_savings_plan_recommendations",
    {
      title: "Savings Plans purchase recommendations",
      description:
        "AWS's recommended Savings Plans commitment. Defaults: Compute Savings Plan, 1 year, no upfront, 30-day lookback. The hourly commitment is a recurring spend; savings are AWS's estimate.",
      inputSchema: {
        type: z.enum(["COMPUTE_SP", "EC2_INSTANCE_SP", "SAGEMAKER_SP"]).default("COMPUTE_SP"),
        term: z.enum(["ONE_YEAR", "THREE_YEARS"]).default("ONE_YEAR"),
        payment: z.enum(["NO_UPFRONT", "PARTIAL_UPFRONT", "ALL_UPFRONT"]).default("NO_UPFRONT"),
        lookback: z.enum(["SEVEN_DAYS", "THIRTY_DAYS", "SIXTY_DAYS"]).default("THIRTY_DAYS"),
      },
    },
    async ({ type, term, payment, lookback }) => {
      const input = { SavingsPlansType: type, TermInYears: term, PaymentOption: payment, LookbackPeriodInDays: lookback } as const;
      const r = await cached("GetSavingsPlansPurchaseRecommendation", input, () => costExplorer.send(new GetSavingsPlansPurchaseRecommendationCommand(input)));
      const rec = r.SavingsPlansPurchaseRecommendation;
      const s = rec?.SavingsPlansPurchaseRecommendationSummary;
      const details = (rec?.SavingsPlansPurchaseRecommendationDetails ?? []).map((d) => ({
        hourly_commitment: round2(num(d.HourlyCommitmentToPurchase)),
        estimated_monthly_savings: round2(num(d.EstimatedMonthlySavingsAmount)),
        estimated_savings_pct: round2(num(d.EstimatedSavingsPercentage)),
        current_avg_hourly_on_demand: round2(num(d.CurrentAverageHourlyOnDemandSpend)),
        upfront_cost: round2(num(d.UpfrontCost)),
        estimated_roi_pct: round2(num(d.EstimatedROI)),
        account: d.AccountId,
      })).sort((a, b) => b.estimated_monthly_savings - a.estimated_monthly_savings);
      const none = !s && details.length === 0;
      return ok(
        none
          ? `No ${type} recommendation for ${term}/${payment} (AWS found no commitment that would save money over the last ${lookback}).`
          : `Commit ${usd(num(s?.HourlyCommitmentToPurchase))}/hour (${type}, ${term}, ${payment}) to save about ${usd(num(s?.EstimatedMonthlySavingsAmount))}/month (${round2(num(s?.EstimatedSavingsPercentage))}%).`,
        {
          currency: "USD",
          options: { type, term, payment, lookback },
          summary_figures: s && {
            hourly_commitment: round2(num(s.HourlyCommitmentToPurchase)),
            estimated_monthly_savings: round2(num(s.EstimatedMonthlySavingsAmount)),
            estimated_savings_pct: round2(num(s.EstimatedSavingsPercentage)),
            estimated_on_demand_cost_with_current_commitment: round2(num(s.EstimatedOnDemandCostWithCurrentCommitment)),
            estimated_total_cost_of_plan: round2(num(s.EstimatedTotalCost)),
            estimated_roi_pct: round2(num(s.EstimatedROI)),
            current_on_demand_spend: round2(num(s.CurrentOnDemandSpend)),
          },
          details: details.slice(0, 10),
          note: payment === "NO_UPFRONT" ? "No upfront payment, so there is no payback period; savings start immediately but the commitment is binding for the term." : undefined,
        },
      );
    },
  );

  defineTool(
    server,
    "get_reservation_coverage",
    {
      title: "Reserved Instance coverage",
      description: "Reserved Instance / reserved capacity coverage per service (EC2, RDS, ElastiCache, OpenSearch, Redshift...): reserved vs on-demand hours and on-demand cost left uncovered.",
      inputSchema: { ...periodShape, limit: z.number().int().min(1).max(30).default(10) },
    },
    async ({ start, end, limit }) => {
      const period = resolvePeriod(start, end);
      const base: GetReservationCoverageCommandInput = { TimePeriod: { Start: period.start, End: period.end }, Granularity: "MONTHLY", GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }] };
      const pages = await collectPages((token) =>
        cached("GetReservationCoverage", { ...base, token }, () => costExplorer.send(new GetReservationCoverageCommand({ ...base, NextPageToken: token }))),
      );
      const per = new Map<string, { reserved: number; onDemand: number; total: number; onDemandCost: number }>();
      for (const t of pages.flatMap((p) => p.CoveragesByTime ?? [])) {
        for (const g of t.Groups ?? []) {
          const key = g.Attributes?.SERVICE ?? "(all)";
          const e = per.get(key) ?? { reserved: 0, onDemand: 0, total: 0, onDemandCost: 0 };
          e.reserved += num(g.Coverage?.CoverageHours?.ReservedHours);
          e.onDemand += num(g.Coverage?.CoverageHours?.OnDemandHours);
          e.total += num(g.Coverage?.CoverageHours?.TotalRunningHours);
          e.onDemandCost += num(g.Coverage?.CoverageCost?.OnDemandCost);
          per.set(key, e);
        }
      }
      const rows = [...per].map(([service, e]) => ({
        service,
        coverage_pct: e.total > 0 ? round2((e.reserved / e.total) * 100) : null,
        reserved_hours: Math.round(e.reserved),
        on_demand_hours: Math.round(e.onDemand),
        on_demand_cost_uncovered: round2(e.onDemandCost),
      })).sort((a, b) => b.on_demand_cost_uncovered - a.on_demand_cost_uncovered);
      const uncovered = rows.reduce((s, r) => s + r.on_demand_cost_uncovered, 0);
      return ok(
        rows.length ? `${rows.length} service(s) with reservable usage; ${usd(uncovered)} ran on-demand in ${period.start}..${period.end}.` : "No reservation coverage data (no reservable usage in this period).",
        { currency: "USD", period, on_demand_cost_uncovered: round2(uncovered), by_service: rows.slice(0, limit), omitted: Math.max(0, rows.length - limit) },
      );
    },
  );

  defineTool(
    server,
    "get_cost_anomalies",
    {
      title: "Cost anomalies",
      description: "Cost anomalies detected by AWS Cost Anomaly Detection, with impact and root causes. Returns an empty list with a note when no anomaly monitor is set up.",
      inputSchema: { ...periodShape, limit: z.number().int().min(1).max(30).default(10) },
    },
    async ({ start, end, limit }) => {
      // Cost Anomaly Detection only looks back 90 days, and its end date is inclusive.
      const period = resolvePeriod(start, end);
      const base = { DateInterval: { StartDate: period.start, EndDate: new Date(Date.parse(period.end) - 86_400_000).toISOString().slice(0, 10) }, MaxResults: 100 };
      const pages = await collectPages((token) =>
        cached("GetAnomalies", { ...base, token }, () => costExplorer.send(new GetAnomaliesCommand({ ...base, NextPageToken: token }))),
      );
      const all = pages.flatMap((p) => p.Anomalies ?? []).map((a) => ({
        id: a.AnomalyId,
        start: a.AnomalyStartDate,
        end: a.AnomalyEndDate,
        total_impact: round2(a.Impact?.TotalImpact ?? 0),
        max_daily_impact: round2(a.Impact?.MaxImpact ?? 0),
        impact_pct: a.Impact?.TotalImpactPercentage === undefined ? undefined : round2(a.Impact.TotalImpactPercentage),
        actual_spend: round2(a.Impact?.TotalActualSpend ?? 0),
        expected_spend: round2(a.Impact?.TotalExpectedSpend ?? 0),
        root_causes: (a.RootCauses ?? []).slice(0, 3).map((c) => ({ service: c.Service, region: c.Region, usage_type: c.UsageType, account: c.LinkedAccountName ?? c.LinkedAccount })),
      })).sort((a, b) => b.total_impact - a.total_impact);
      const total = all.reduce((s, a) => s + a.total_impact, 0);
      return ok(
        all.length ? `${all.length} cost anomal${all.length === 1 ? "y" : "ies"} with ${usd(total)} total impact.` : "No cost anomalies found. If you expected some, check that a Cost Anomaly Detection monitor exists (Billing console > Cost Anomaly Detection).",
        { currency: "USD", period, total_impact: round2(total), anomalies: all.slice(0, limit), omitted: Math.max(0, all.length - limit) },
      );
    },
  );
}
