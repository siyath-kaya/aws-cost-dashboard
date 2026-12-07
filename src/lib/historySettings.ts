"use client"

import { useSyncExternalStore } from "react"

// How many days of history each service sparkline shows. Cost Explorer keeps daily data for 14 months.
export const DEFAULT_HISTORY_DAYS = 45
export const MIN_HISTORY_DAYS = 7
export const MAX_HISTORY_DAYS = 365

const KEY = "service-history-days"
const EVENT = "service-history-days-changed"

export const isValidHistoryDays = (n: number) =>
  Number.isInteger(n) && n >= MIN_HISTORY_DAYS && n <= MAX_HISTORY_DAYS

export function getHistoryDays(): number {
  try {
    const n = Number(localStorage.getItem(KEY))
    if (isValidHistoryDays(n)) return n
  } catch {}
  return DEFAULT_HISTORY_DAYS
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback)
  window.addEventListener(EVENT, callback)
  return () => {
    window.removeEventListener("storage", callback)
    window.removeEventListener(EVENT, callback)
  }
}

export function saveHistoryDays(days: number) {
  try {
    localStorage.setItem(KEY, String(days))
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function resetHistoryDays() {
  try {
    localStorage.removeItem(KEY)
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function useHistoryDays(): number {
  return useSyncExternalStore(subscribe, getHistoryDays, () => DEFAULT_HISTORY_DAYS)
}
