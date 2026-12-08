import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Finding, bySavingsDesc, findingInputSchema, totalSavings } from "../../../src/lib/insights";
import { readInsights, writeInsights } from "../../../src/lib/findingsStore";
import { insightsToMarkdown } from "../lib/markdown";

const base = {
  title: "Rightsize 4 over-provisioned instances",
  category: "rightsizing",
  summary: "Four instances run below 10% CPU.",
  evidence: "Max CPU 8% over 14 days; $412.10/month current cost.",
  estMonthlySavingsUsd: 200,
  confidence: "high",
  effort: "low",
  risk: "low",
  actionSteps: ["Resize to m5.xlarge"],
};
const f = (id: string, savings: number | null): Finding => ({ ...(base as Omit<Finding, "id">), id, estMonthlySavingsUsd: savings });

describe("findingInputSchema", () => {
  it("accepts a valid finding, with or without a savings estimate", () => {
    expect(findingInputSchema.safeParse(base).success).toBe(true);
    expect(findingInputSchema.safeParse({ ...base, estMonthlySavingsUsd: null }).success).toBe(true);
  });
  it("rejects bad categories, negative savings and empty steps", () => {
    expect(findingInputSchema.safeParse({ ...base, category: "magic" }).success).toBe(false);
    expect(findingInputSchema.safeParse({ ...base, estMonthlySavingsUsd: -5 }).success).toBe(false);
    expect(findingInputSchema.safeParse({ ...base, actionSteps: [] }).success).toBe(false);
    expect(findingInputSchema.safeParse({ ...base, estMonthlySavingsUsd: undefined }).success).toBe(false);
  });
});

describe("sorting and totals", () => {
  it("sorts by savings with unquantified findings last, and ignores them in the total", () => {
    const list = [f("a", null), f("b", 50), f("c", 300)];
    expect([...list].sort(bySavingsDesc).map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(totalSavings(list)).toBe(350);
  });
});

describe("findings store", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "findings-"));
    process.env.MCP_DATA_DIR = dir;
  });
  afterEach(() => {
    delete process.env.MCP_DATA_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("starts empty when no file exists", () => expect(readInsights().findings).toEqual([]));
  it("round-trips through the JSON file", () => {
    writeInsights({ ...readInsights(), executiveSummary: "Hello", findings: [f("a", 10)] });
    const back = readInsights();
    expect(back.findings).toHaveLength(1);
    expect(back.executiveSummary).toBe("Hello");
    expect(back.updatedAt).not.toBeNull();
  });
  it("survives a corrupt file", () => {
    fs.writeFileSync(path.join(dir, "findings.json"), "{ nope");
    expect(readInsights().findings).toEqual([]);
  });
});

describe("insightsToMarkdown", () => {
  it("lists findings by savings with the estimated total", () => {
    const md = insightsToMarkdown({ executiveSummary: "Summary.", findings: [f("a", 10), f("b", 90)], period: { start: "2026-11-01", end: "2026-12-01" }, includeInReport: true, updatedAt: null });
    expect(md).toContain("$100.00");
    expect(md.indexOf("$90.00/month")).toBeLessThan(md.indexOf("$10.00/month"));
    expect(md).toContain("Verify before acting");
  });
});
