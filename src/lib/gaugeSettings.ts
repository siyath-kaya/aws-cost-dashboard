"use client"

import { useSyncExternalStore } from "react"

export interface GaugeLimits {
  low: number
  high: number
}

export interface GaugeSettings {
  infra: GaugeLimits
  bedrock: GaugeLimits
}

// Placeholder limits (USD per day) used until the user saves their own on the Settings page.
export const DEFAULT_SETTINGS: GaugeSettings = {
  infra: { low: 500, high: 700 },
  bedrock: { low: 100, high: 200 },
}

// A gauge's 100% mark is the higher limit plus 30%.
export const GAUGE_MAX_FACTOR = 1.3
export const gaugeMax = (limits: GaugeLimits) => limits.high * GAUGE_MAX_FACTOR

const KEY = "gauge-settings"
const EVENT = "gauge-settings-changed"

function isLimits(v: unknown): v is GaugeLimits {
  const l = v as GaugeLimits
  return !!l && Number.isFinite(l.low) && Number.isFinite(l.high) && l.low >= 0 && l.high > l.low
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
  cachedValue = DEFAULT_SETTINGS
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (isLimits(parsed?.infra) && isLimits(parsed?.bedrock)) {
        cachedValue = { infra: parsed.infra, bedrock: parsed.bedrock }
      }
    } catch {}
  }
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
