import { describe, expect, it } from "vitest"
import { DEFAULT_SETTINGS, GaugeSettings, dailyLimits, daysInMonth, monthlyLimit, parseGaugeSettings } from "../gaugeSettings"

const monthly: GaugeSettings = {
  ...DEFAULT_SETTINGS,
  mode: "monthly",
  monthly: { infra: { low: 15000, high: 21700 }, bedrock: { low: 3000, high: 6000 } },
}

describe("daysInMonth", () => {
  it.each([["2026-12-09", 31], ["2026-11-30", 30], ["2026-02-10", 28], ["2028-02-10", 29]])("%s -> %i", (d, n) => expect(daysInMonth(d)).toBe(n))
})

describe("dailyLimits", () => {
  it("uses the entered daily limits as they are", () => {
    expect(dailyLimits(DEFAULT_SETTINGS, "infra", "2026-12-09")).toEqual({ low: 500, high: 700 })
  })
  it("divides monthly limits by the days of the billing day's month", () => {
    expect(dailyLimits(monthly, "infra", "2026-12-09")).toEqual({ low: 15000 / 31, high: 21700 / 31 }) // 31 days -> 700
    expect(dailyLimits(monthly, "infra", "2026-12-09").high).toBe(700)
    expect(dailyLimits(monthly, "infra", "2026-11-09").high).toBeCloseTo(21700 / 30)
    expect(dailyLimits(monthly, "bedrock", "2026-02-09")).toEqual({ low: 3000 / 28, high: 6000 / 28 })
  })
})

describe("monthlyLimit", () => {
  it("is the entered monthly higher limit in monthly mode", () => expect(monthlyLimit(monthly, "infra")).toBe(21700))
  it("is the daily higher limit x 30 in daily mode", () => expect(monthlyLimit(DEFAULT_SETTINGS, "infra")).toBe(21000))
})

describe("parseGaugeSettings", () => {
  it("defaults when nothing valid is stored", () => {
    expect(parseGaugeSettings(null)).toBe(DEFAULT_SETTINGS)
    expect(parseGaugeSettings("{ nope")).toBe(DEFAULT_SETTINGS)
    expect(parseGaugeSettings(JSON.stringify({ mode: "daily" }))).toBe(DEFAULT_SETTINGS)
  })
  it("round-trips the current format", () => {
    expect(parseGaugeSettings(JSON.stringify(monthly))).toEqual(monthly)
  })
  it("migrates settings saved before monthly limits existed (daily limits only)", () => {
    const old = { infra: { low: 400, high: 600 }, bedrock: { low: 50, high: 90 } }
    const s = parseGaugeSettings(JSON.stringify(old))
    expect(s.mode).toBe("daily")
    expect(s.daily).toEqual(old)
    expect(s.monthly.infra).toEqual({ low: 12000, high: 18000 })
  })
  it("rejects limits where high <= low", () => {
    const bad = { ...monthly, monthly: { ...monthly.monthly, infra: { low: 10, high: 10 } } }
    expect(parseGaugeSettings(JSON.stringify(bad))).toBe(DEFAULT_SETTINGS)
  })
})
