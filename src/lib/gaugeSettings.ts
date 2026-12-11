"use client"

import { useSyncExternalStore } from "react"

export interface GaugeLimits {
  low: number
  high: number
}

export type GaugeKey = "infra" | "bedrock"
export type LimitSet = Record<GaugeKey, GaugeLimits>

// Limits can be entered per day or per month. Both sets are kept so switching the toggle doesn't lose
// what was typed; `mode` says which set the dashboard uses.
export type LimitMode = "daily" | "monthly"

export interface GaugeSettings {
  mode: LimitMode
  daily: LimitSet // USD per day
  monthly: LimitSet // USD per month
}

// Placeholder limits used until the user saves their own on the Settings page.
const DEFAULT_DAILY: LimitSet = {
  infra: { low: 500, high: 700 },
  bedrock: { low: 100, high: 200 },
}

// A month's worth at the old 30-day convention, so switching modes starts from comparable numbers.
const scaleSet = (set: LimitSet, factor: number): LimitSet => ({
  infra: { low: set.infra.low * factor, high: set.infra.high * factor },
  bedrock: { low: set.bedrock.low * factor, high: set.bedrock.high * factor },
})

export const DEFAULT_SETTINGS: GaugeSettings = {
  mode: "daily",
  daily: DEFAULT_DAILY,
  monthly: scaleSet(DEFAULT_DAILY, 30),
}

// A gauge's 100% mark is the higher limit plus 30%.
export const GAUGE_MAX_FACTOR = 1.3
export const gaugeMax = (limits: GaugeLimits) => limits.high * GAUGE_MAX_FACTOR

// In daily mode the chart's monthly limit is the daily higher limit x 30.
export const DAYS_PER_MONTH_FOR_DAILY_LIMITS = 30

// Number of days in the month of a YYYY-MM-DD date.
export function daysInMonth(date: string): number {
  const [y, m] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

// The daily limits a gauge should use for a billing day. In monthly mode the monthly limits are divided
// by the number of days in that day's month (so the same monthly budget gives a smaller daily limit in a
// 31-day month than in a 28-day one).
export function dailyLimits(settings: GaugeSettings, key: GaugeKey, billingDate: string): GaugeLimits {
  if (settings.mode === "daily") return settings.daily[key]
  const days = daysInMonth(billingDate)
  const m = settings.monthly[key]
  return { low: m.low / days, high: m.high / days }
}

// The month's limit shown on the cost chart: the monthly higher limit as entered, or the daily higher
// limit x 30 when limits are entered per day.
export function monthlyLimit(settings: GaugeSettings, key: GaugeKey): number {
  return settings.mode === "monthly" ? settings.monthly[key].high : settings.daily[key].high * DAYS_PER_MONTH_FOR_DAILY_LIMITS
}

const KEY = "gauge-settings"
const EVENT = "gauge-settings-changed"

export function isLimits(v: unknown): v is GaugeLimits {
  const l = v as GaugeLimits
  return !!l && Number.isFinite(l.low) && Number.isFinite(l.high) && l.low >= 0 && l.high > l.low
}

const isLimitSet = (v: unknown): v is LimitSet => !!v && isLimits((v as LimitSet).infra) && isLimits((v as LimitSet).bedrock)

// Reads what is stored. Settings saved before monthly limits existed were just { infra, bedrock } in USD
// per day; they become daily-mode settings with the monthly set derived from them.
export function parseGaugeSettings(raw: string | null): GaugeSettings {
  if (!raw) return DEFAULT_SETTINGS
  try {
    const p = JSON.parse(raw)
    if ((p?.mode === "daily" || p?.mode === "monthly") && isLimitSet(p.daily) && isLimitSet(p.monthly)) {
      return { mode: p.mode, daily: p.daily, monthly: p.monthly }
    }
    if (isLimitSet(p)) {
      const daily: LimitSet = { infra: p.infra, bedrock: p.bedrock }
      return { mode: "daily", daily, monthly: scaleSet(daily, 30) }
    }
  } catch {}
  return DEFAULT_SETTINGS
}

// useSyncExternalStore needs a stable snapshot, so the parsed value is cached per raw string.
let cachedRaw: string | null = null
let cachedValue: GaugeSettings = DEFAULT_SETTINGS

function getSnapshot(): GaugeSettings {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {}
  if (raw === cachedRaw) return cachedValue
  cachedRaw = raw
  cachedValue = parseGaugeSettings(raw)
  return cachedValue
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback)
  window.addEventListener(EVENT, callback)
  return () => {
    window.removeEventListener("storage", callback)
    window.removeEventListener(EVENT, callback)
  }
}

export function saveGaugeSettings(settings: GaugeSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function resetGaugeSettings() {
  try {
    localStorage.removeItem(KEY)
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function useGaugeSettings(): GaugeSettings {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_SETTINGS)
}
