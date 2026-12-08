import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { readInsights, writeInsights } from "../../../src/lib/findingsStore";
import { EXECUTIVE_SUMMARY_MAX_WORDS, Finding, FindingInput, bySavingsDesc, findingInputSchema, findingShape, totalSavings } from "../../../src/lib/insights";
import { insightsToMarkdown } from "../lib/markdown";
import { resolvePeriod } from "../lib/period";
import { fail, ok } from "../lib/result";
import { round2 } from "../lib/stats";
import { defineTool, periodShape } from "./define";

const usd = (n: number) => `$${round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const running = (findings: Finding[]) => ({ finding_count: findings.length, total_estimated_monthly_savings_usd: round2(totalSavings(findings)) });

// These tools only touch the local findings file; nothing here calls AWS.
export function registerReportTools(server: McpServer) {
  defineTool(
    server,
    "add_finding",
    {
      title: "Add a finding",
      description:
        "Record one cost-saving opportunity for the report. Use ONLY numbers returned by the data tools; if the saving cannot be quantified from them, set estMonthlySavingsUsd to null rather than guessing.",
      inputSchema: findingShape,
      readOnly: false,
    },
    async (args) => {
      const input: FindingInput = findingInputSchema.parse(args);
      const store = readInsights();
      const finding: Finding = { id: randomUUID().slice(0, 8), ...input };
      const next = writeInsights({ ...store, findings: [...store.findings, finding] });
      return ok(`Added "${finding.title}" (${finding.id}). Running total: ${usd(totalSavings(next.findings))}/month across ${next.findings.length} finding(s).`, { id: finding.id, ...running(next.findings) });
    },
  );

  defineTool(
    server,
    "list_findings",
    { title: "List findings", description: "The stored findings, highest estimated savings first, plus the executive summary.", inputSchema: {}, readOnly: false },
    async () => {
      const store = readInsights();
      const findings = [...store.findings].sort(bySavingsDesc);
      return ok(`${findings.length} finding(s), ${usd(totalSavings(findings))}/month estimated.`, {
        executive_summary: store.executiveSummary,
        period: store.period,
        findings,
        ...running(findings),
      });
    },
  );

  defineTool(
    server,
    "update_finding",
    {
      title: "Update a finding",
      description: "Change fields of a stored finding by id. Only the fields you pass are changed.",
      inputSchema: { id: z.string(), ...z.object(findingShape).partial().shape },
      readOnly: false,
    },
    async ({ id, ...changes }) => {
      const store = readInsights();
      const existing = store.findings.find((f) => f.id === id);
      if (!existing) return fail(`No finding with id "${id}". Use list_findings to see the ids.`);
      const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
      const updated: Finding = { ...existing, ...findingInputSchema.parse({ ...existing, ...defined }), id };
      const next = writeInsights({ ...store, findings: store.findings.map((f) => (f.id === id ? updated : f)) });
      return ok(`Updated "${updated.title}". Running total: ${usd(totalSavings(next.findings))}/month.`, { id, ...running(next.findings) });
    },
  );

  defineTool(
    server,
    "remove_finding",
    { title: "Remove a finding", description: "Delete one stored finding by id.", inputSchema: { id: z.string() }, readOnly: false, destructive: true },
    async ({ id }) => {
      const store = readInsights();
      const existing = store.findings.find((f) => f.id === id);
      if (!existing) return fail(`No finding with id "${id}".`);
      const next = writeInsights({ ...store, findings: store.findings.filter((f) => f.id !== id) });
      return ok(`Removed "${existing.title}".`, running(next.findings));
    },
  );

  defineTool(
    server,
    "set_executive_summary",
    {
      title: "Set executive summary",
      description: `A short narrative for the top of the insights section (at most ${EXECUTIVE_SUMMARY_MAX_WORDS} words): what the spend looks like and the biggest opportunities.`,
      inputSchema: { summary: z.string().min(20) },
      readOnly: false,
    },
    async ({ summary }) => {
      const words = summary.trim().split(/\s+/).length;
      if (words > EXECUTIVE_SUMMARY_MAX_WORDS) return fail(`Summary is ${words} words; keep it under ${EXECUTIVE_SUMMARY_MAX_WORDS}.`);
      writeInsights({ ...readInsights(), executiveSummary: summary.trim() });
      return ok(`Executive summary saved (${words} words).`);
    },
  );

  defineTool(
    server,
    "generate_report",
    {
      title: "Generate report",
      description:
        "Finalise the review. The dashboard's PDF is built in the browser, so this saves the period and findings for the dashboard's 'Create a report' button (which adds a 'Cost Optimization Insights' section) and writes a Markdown copy to reports/. Returns the dashboard URL and the file path.",
      inputSchema: { ...periodShape, includeInsights: z.boolean().default(true) },
      readOnly: false,
    },
    async ({ start, end, includeInsights }) => {
      const period = resolvePeriod(start, end);
      const store = writeInsights({ ...readInsights(), period: { start: period.start, end: period.end }, includeInReport: includeInsights });
      const dir = path.join(process.cwd(), "reports");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `cost-review-${period.start}_${period.end}.md`);
      fs.writeFileSync(file, insightsToMarkdown(store));
      const top = [...store.findings].sort(bySavingsDesc).slice(0, 3).map((f) => ({ id: f.id, title: f.title, estMonthlySavingsUsd: f.estMonthlySavingsUsd }));
      return ok(
        store.findings.length
          ? `Saved ${store.findings.length} finding(s) (${usd(totalSavings(store.findings))}/month estimated). Open the dashboard and click "Create a report" for the PDF.`
          : "No findings stored, so the PDF will have no insights section.",
        {
          dashboard_url: process.env.DASHBOARD_URL || "http://localhost:3000",
          markdown_path: file,
          included_in_pdf: includeInsights && store.findings.length > 0,
          top_findings: top,
          ...running(store.findings),
          next_step: "In the dashboard, click 'Create a report'. The PDF is generated in the browser and downloaded.",
        },
      );
    },
  );

  defineTool(
    server,
    "clear_findings",
    { title: "Clear findings", description: "Delete all stored findings, the executive summary and the period. Call at the start of a new analysis.", inputSchema: {}, readOnly: false, destructive: true },
    async () => {
      const n = readInsights().findings.length;
      writeInsights({ executiveSummary: null, findings: [], period: null, includeInReport: true, updatedAt: null });
      return ok(`Cleared ${n} finding(s).`);
    },
  );
}
