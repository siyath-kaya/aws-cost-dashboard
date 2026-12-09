"use client"

import { useSyncExternalStore } from "react"
import { MAX_MONITORS, PodMonitor, validateMonitorInput } from "@/lib/k8s"

// The list of pods to monitor, kept in this browser (like the gauge limits). The dashboard sends it to
// the server on every check; nothing is stored server-side.

const KEY = "pod-monitors"
const EVENT = "pod-monitors-changed"
const EMPTY: PodMonitor[] = []

const isMonitor = (v: unknown): v is PodMonitor => {
  const m = v as PodMonitor
  return !!m && typeof m.id === "string" && typeof m.name === "string" && validateMonitorInput(m) === null
}

// useSyncExternalStore needs a stable snapshot, so the parsed list is cached per raw string.
let cachedRaw: string | null = null
let cachedValue: PodMonitor[] = EMPTY

function getSnapshot(): PodMonitor[] {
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
      if (Array.isArray(parsed)) cachedValue = parsed.filter(isMonitor).slice(0, MAX_MONITORS)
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

function save(list: PodMonitor[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function addPodMonitor(m: Omit<PodMonitor, "id">) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  save([...getSnapshot(), { id, ...m }].slice(0, MAX_MONITORS))
}

export function removePodMonitor(id: string) {
  save(getSnapshot().filter((m) => m.id !== id))
}

export function usePodMonitors(): PodMonitor[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY)
}
