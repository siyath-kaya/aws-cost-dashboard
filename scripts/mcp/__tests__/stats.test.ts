import { describe, expect, it } from "vitest";
import { classifyBedrockUsageType, pctChange, rankGroups, round2, topMovers, trendStats } from "../lib/stats";

const m = (o: Record<string, number>) => new Map(Object.entries(o));

describe("pctChange / round2", () => {
  it("is null without a baseline", () => expect(pctChange(10, 0)).toBeNull());
  it("computes percentages to 2 decimals", () => expect(pctChange(150, 100)).toBe(50));
  it("rounds money to cents", () => expect(round2(1.005 + 1.234)).toBe(2.24));
});

describe("rankGroups", () => {
  const r = rankGroups(m({ a: 50, b: 30, c: 15, d: 5 }), m({ a: 25, b: 30 }), 2);
  it("sorts by cost and caps the list, reporting what was left out", () => {
    expect(r.rows.map((x) => x.key)).toEqual(["a", "b"]);
    expect(r.omitted).toEqual({ count: 2, cost: 20 });
    expect(r.total).toBe(100);
  });
  it("adds share and change vs the previous period", () => {
    expect(r.rows[0]).toMatchObject({ pct_of_total: 50, previous_cost: 25, change_usd: 25, change_pct: 100 });
    expect(r.rows[1].change_pct).toBe(0);
  });
});

describe("topMovers", () => {
  const t = topMovers(m({ a: 100, b: 10, c: 0.5 }), m({ a: 40, b: 60, d: 20 }), 5);
  it("splits increases and decreases, biggest first", () => {
    expect(t.increases.map((x) => x.key)).toEqual(["a"]);
    expect(t.decreases.map((x) => x.key)).toEqual(["b", "d"]);
  });
  it("ignores moves under the noise floor", () => expect([...t.increases, ...t.decreases].some((x) => x.key === "c")).toBe(false));
});

describe("trendStats", () => {
  const pts = [10, 10, 10, 10, 40].map((cost, i) => ({ date: `2026-01-0${i + 1}`, cost }));
  it("finds mean, peak and spike days", () => {
    const s = trendStats(pts);
    expect(s.mean).toBe(16);
    expect(s.max).toBe(40);
    expect(s.max_date).toBe("2026-01-05");
    expect(s.spike_days).toEqual([{ date: "2026-01-05", cost: 40 }]);
  });
  it("handles an empty series", () => expect(trendStats([]).spike_days_count).toBe(0));
});

describe("classifyBedrockUsageType", () => {
  it.each([
    ["USE1-Nova-Pro-input-tokens", "input"],
    ["USE1-Claude3Sonnet-output-tokens", "output"],
    ["USE1-Claude3Sonnet-cache-read-input-token-count", "cache_read"],
    ["USE1-Claude3Sonnet-cache-write-input-token-count", "cache_write"],
    ["USE1-ProvisionedThroughput-ModelUnit", "provisioned"],
    ["USE1-Nova-Pro-batch-input-tokens", "batch"],
    ["USE1-Something-else", "other"],
  ])("%s -> %s", (usageType, kind) => expect(classifyBedrockUsageType(usageType)).toBe(kind));
});
