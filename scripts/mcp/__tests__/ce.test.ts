import { describe, expect, it } from "vitest";
import { ToolInputError } from "../lib/period";
import { parseGroupBy, parseResults, sumGroups, sumTotal } from "../lib/ce";
import { describeError, AwsCallError } from "../lib/result";

// Fixture shaped like Cost Explorer's GetCostAndUsage ResultsByTime.
const grouped = [
  { TimePeriod: { Start: "2026-11-01" }, Groups: [
    { Keys: ["Amazon EC2"], Metrics: { UnblendedCost: { Amount: "100.456" } } },
    { Keys: ["Amazon S3"], Metrics: { UnblendedCost: { Amount: "20" } } },
  ] },
  { TimePeriod: { Start: "2026-12-01" }, Groups: [{ Keys: ["Amazon EC2"], Metrics: { UnblendedCost: { Amount: "5" } } }] },
];

describe("parseResults", () => {
  it("sums groups into period totals", () => {
    const pts = parseResults([grouped]);
    expect(pts.map((p) => p.total)).toEqual([120.456, 5]);
    expect(sumTotal(pts)).toBeCloseTo(125.456);
    expect(sumGroups(pts).get("Amazon EC2")).toBeCloseTo(105.456);
  });
  it("reads the Total when there is no group-by", () => {
    const pts = parseResults([[{ TimePeriod: { Start: "2026-11-01" }, Total: { UnblendedCost: { Amount: "7.5" } } }]]);
    expect(pts[0].total).toBe(7.5);
  });
  it("merges pages that cover the same period", () => {
    const pts = parseResults([[grouped[0]], [grouped[0]]]);
    expect(pts).toHaveLength(1);
    expect(pts[0].groups.get("Amazon S3")).toBe(40);
  });
  it("strips the 'key$' prefix from tag groups and labels untagged cost", () => {
    const pts = parseResults(
      [[{ TimePeriod: { Start: "2026-11-01" }, Groups: [{ Keys: ["team$data"], Metrics: { UnblendedCost: { Amount: "3" } } }, { Keys: ["team$"], Metrics: { UnblendedCost: { Amount: "1" } } }] }]],
      { Type: "TAG", Key: "team" },
    );
    expect([...pts[0].groups]).toEqual([["data", 3], ["(untagged)", 1]]);
  });
});

describe("parseGroupBy", () => {
  it("maps dimensions and tags", () => {
    expect(parseGroupBy("REGION")).toEqual({ Type: "DIMENSION", Key: "REGION" });
    expect(parseGroupBy("TAG:team")).toEqual({ Type: "TAG", Key: "team" });
  });
  it("rejects anything else", () => {
    expect(() => parseGroupBy("INSTANCE_TYPE")).toThrow(ToolInputError);
    expect(() => parseGroupBy("TAG:")).toThrow(ToolInputError);
  });
});

describe("describeError", () => {
  it("names the missing IAM permission", () => {
    const e = new AwsCallError("GetAnomalies", Object.assign(new Error("denied"), { name: "AccessDeniedException" }));
    expect(describeError(e)).toContain("ce:GetAnomalies");
  });
  it("explains credential problems", () => {
    expect(describeError(Object.assign(new Error("bad"), { name: "UnrecognizedClientException" }))).toContain(".env.local");
  });
  it("passes input errors through", () => expect(describeError(new ToolInputError("bad dates"))).toBe("bad dates"));
});
