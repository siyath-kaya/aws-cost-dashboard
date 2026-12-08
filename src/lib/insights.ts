import { z } from "zod";

// Cost-optimisation findings written by Claude through the MCP server and rendered in the PDF report.
// Isomorphic (no Node imports): the report code in the browser only needs the types.

export const FINDING_CATEGORIES = [
  "rightsizing",
  "commitments",
  "idle_resources",
  "storage",
  "data_transfer",
  "bedrock",
  "anomaly",
  "architecture",
  "other",
] as const;

export const LEVELS = ["low", "medium", "high"] as const;

// Raw shape (not z.object) so the MCP SDK can use it directly as a tool input schema.
export const findingShape = {
  title: z.string().min(5).max(140).describe('Short, action-oriented, e.g. "Rightsize 4 over-provisioned m5.2xlarge instances"'),
  category: z.enum(FINDING_CATEGORIES),
  summary: z.string().min(10).max(600).describe("1-3 sentences: what was found and why it matters"),
  evidence: z.string().min(1).max(1200).describe("The numbers that back it up, copied from tool results"),
  estMonthlySavingsUsd: z.number().nonnegative().nullable().describe("Estimated USD saved per month, or null when it cannot be quantified from tool results"),
  confidence: z.enum(LEVELS),
  effort: z.enum(LEVELS),
  risk: z.enum(LEVELS),
  actionSteps: z.array(z.string().min(1).max(300)).min(1).max(12).describe("Concrete steps, in order"),
  affectedResources: z.array(z.string().max(200)).max(50).optional(),
};

export const findingInputSchema = z.object(findingShape);
export type FindingInput = z.infer<typeof findingInputSchema>;
export type Finding = FindingInput & { id: string };

export const EXECUTIVE_SUMMARY_MAX_WORDS = 160;

export interface Insights {
  executiveSummary: string | null;
  findings: Finding[];
  period: { start: string; end: string } | null; // the period the review covered
  includeInReport: boolean;
  updatedAt: string | null;
}

export const EMPTY_INSIGHTS: Insights = {
  executiveSummary: null,
  findings: [],
  period: null,
  includeInReport: true,
  updatedAt: null,
};

// Highest saving first; findings with no estimate go last.
export const bySavingsDesc = (a: Finding, b: Finding) =>
  (b.estMonthlySavingsUsd ?? -1) - (a.estMonthlySavingsUsd ?? -1);

export const totalSavings = (findings: Finding[]) =>
  findings.reduce((s, f) => s + (f.estMonthlySavingsUsd ?? 0), 0);
