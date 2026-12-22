"use client"

import { useSyncExternalStore } from "react"
import { HttpMonitor, MAX_HTTP_MONITORS, validateHttpMonitorInput } from "@/lib/httpHealth"

// The list of web links to health-check, kept in this browser (like the pod monitors). The dashboard sends it to
// the server on every check; nothing is stored server-side.

const KEY = "http-monitors"
const EVENT = "http-monitors-changed"
const EMPTY: HttpMonitor[] = []

const isMonitor = (v: unknown): v is HttpMonitor => {
  const m = v as HttpMonitor
  return !!m && typeof m.id === "string" && typeof m.name === "string" && typeof m.url === "string" && validateHttpMonitorInput(m) === null
}

// useSyncExternalStore needs a stable snapshot, so the parsed list is cached per raw string.
let cachedRaw: string | null = null
let cachedValue: HttpMonitor[] = EMPTY

function getSnapshot(): HttpMonitor[] {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {}
  if (raw === cachedRaw) return cachedValue
  cachedRaw = raw
  cachedValue = EMPTY
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) cachedValue = parsed.filter(isMonitor).slice(0, MAX_HTTP_MONITORS)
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

function save(list: HttpMonitor[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function addHttpMonitor(m: Omit<HttpMonitor, "id">) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  save([...getSnapshot(), { id, ...m }].slice(0, MAX_HTTP_MONITORS))
}

export function removeHttpMonitor(id: string) {
  save(getSnapshot().filter((m) => m.id !== id))
}

export function useHttpMonitors(): HttpMonitor[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY)
}
