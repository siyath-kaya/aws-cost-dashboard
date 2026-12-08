import { describe, expect, it } from "vitest";
import { ToolInputError, addDays, previousPeriod, resolvePeriod } from "../lib/period";

describe("resolvePeriod", () => {
  it("defaults to the last full calendar month", () => {
    expect(resolvePeriod(undefined, undefined, new Date("2026-12-08T10:00:00Z"))).toEqual({ start: "2026-11-01", end: "2026-12-01", days: 30 });
  });
  it("wraps the year in January", () => {
    expect(resolvePeriod(undefined, undefined, new Date("2027-01-15T00:00:00Z"))).toEqual({ start: "2026-12-01", end: "2027-01-01", days: 31 });
  });
  it("accepts explicit dates", () => {
    expect(resolvePeriod("2026-02-01", "2026-03-01").days).toBe(28);
  });
  it("rejects a lone date, a reversed range and fake dates", () => {
    expect(() => resolvePeriod("2026-01-01")).toThrow(ToolInputError);
    expect(() => resolvePeriod("2026-02-01", "2026-01-01")).toThrow(/before/);
    expect(() => resolvePeriod("2026-02-30", "2026-03-10")).toThrow(/real calendar/);
  });
});

describe("previousPeriod", () => {
  it("is the equal-length period right before", () => {
    expect(previousPeriod({ start: "2026-11-01", end: "2026-12-01", days: 30 })).toEqual({ start: "2026-10-02", end: "2026-11-01", days: 30 });
  });
  it("addDays crosses month ends", () => expect(addDays("2026-03-01", -1)).toBe("2026-02-28"));
});
