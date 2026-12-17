"use client"

import { useSyncExternalStore } from "react"

// Labels for the image column of the Cluster Images table: an image gets the label of every rule whose
// text it contains (so it can carry several badges). The rules are kept in this browser (like the other settings); nothing is stored server-side.

// Full class names, written out so Tailwind can see them (it can't generate classes from built strings).
export const LABEL_COLORS = {
  slate: { badge: "border-transparent bg-slate-600/15 text-slate-700 dark:text-slate-400", swatch: "bg-slate-500" },
  red: { badge: "border-transparent bg-red-600/15 text-red-700 dark:text-red-400", swatch: "bg-red-500" },
  orange: { badge: "border-transparent bg-orange-600/15 text-orange-700 dark:text-orange-400", swatch: "bg-orange-500" },
  amber: { badge: "border-transparent bg-amber-600/15 text-amber-700 dark:text-amber-400", swatch: "bg-amber-500" },
  yellow: { badge: "border-transparent bg-yellow-600/15 text-yellow-700 dark:text-yellow-400", swatch: "bg-yellow-500" },
  lime: { badge: "border-transparent bg-lime-600/15 text-lime-700 dark:text-lime-400", swatch: "bg-lime-500" },
  green: { badge: "border-transparent bg-green-600/15 text-green-700 dark:text-green-400", swatch: "bg-green-500" },
  emerald: { badge: "border-transparent bg-emerald-600/15 text-emerald-700 dark:text-emerald-400", swatch: "bg-emerald-500" },
  teal: { badge: "border-transparent bg-teal-600/15 text-teal-700 dark:text-teal-400", swatch: "bg-teal-500" },
  cyan: { badge: "border-transparent bg-cyan-600/15 text-cyan-700 dark:text-cyan-400", swatch: "bg-cyan-500" },
  sky: { badge: "border-transparent bg-sky-600/15 text-sky-700 dark:text-sky-400", swatch: "bg-sky-500" },
  blue: { badge: "border-transparent bg-blue-600/15 text-blue-700 dark:text-blue-400", swatch: "bg-blue-500" },
  indigo: { badge: "border-transparent bg-indigo-600/15 text-indigo-700 dark:text-indigo-400", swatch: "bg-indigo-500" },
  violet: { badge: "border-transparent bg-violet-600/15 text-violet-700 dark:text-violet-400", swatch: "bg-violet-500" },
  purple: { badge: "border-transparent bg-purple-600/15 text-purple-700 dark:text-purple-400", swatch: "bg-purple-500" },
  fuchsia: { badge: "border-transparent bg-fuchsia-600/15 text-fuchsia-700 dark:text-fuchsia-400", swatch: "bg-fuchsia-500" },
  pink: { badge: "border-transparent bg-pink-600/15 text-pink-700 dark:text-pink-400", swatch: "bg-pink-500" },
  rose: { badge: "border-transparent bg-rose-600/15 text-rose-700 dark:text-rose-400", swatch: "bg-rose-500" },
} as const

export type LabelColor = keyof typeof LABEL_COLORS
export const COLOR_NAMES = Object.keys(LABEL_COLORS) as LabelColor[]

export interface ImageLabelRule {
  id: string
  match: string // text the image name must contain
  label: string // text of the badge
  color: LabelColor
}

// Shown for an image no rule matches.
export const OTHER_LABEL = { label: "other", badge: "border-border bg-muted text-muted-foreground" }

export const DEFAULT_RULES: ImageLabelRule[] = [
  { id: "kaya", match: "879381281832.dkr.ecr.us-east-1.amazonaws.com", label: "kaya", color: "emerald" },
  { id: "aws", match: "602401143452.dkr.ecr.us-east-1.amazonaws.com", label: "AWS", color: "amber" },
]

export const MAX_RULES = 30

// One badge per matching rule, in the order of the rules; the same label from two rules is shown once.
// An image that matches no rule gets the single "other" badge.
export function labelsFor(image: string, rules: ImageLabelRule[]): { label: string; badge: string }[] {
  const badges = new Map<string, { label: string; badge: string }>()
  for (const r of rules) {
    if (r.match && image.includes(r.match) && !badges.has(r.label)) badges.set(r.label, { label: r.label, badge: LABEL_COLORS[r.color].badge })
  }
  return badges.size > 0 ? [...badges.values()] : [OTHER_LABEL]
}

const KEY = "image-label-rules"
const EVENT = "image-label-rules-changed"

const isRule = (v: unknown): v is ImageLabelRule => {
  const r = v as ImageLabelRule
  return !!r && typeof r.id === "string" && typeof r.match === "string" && typeof r.label === "string" && r.color in LABEL_COLORS
}

// useSyncExternalStore needs a stable snapshot, so the parsed list is cached per raw string.
let cachedRaw: string | null = null
let cachedValue: ImageLabelRule[] = DEFAULT_RULES

function getSnapshot(): ImageLabelRule[] {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {}
  if (raw === cachedRaw) return cachedValue
  cachedRaw = raw
  cachedValue = DEFAULT_RULES
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) cachedValue = parsed.filter(isRule).slice(0, MAX_RULES)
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

function save(list: ImageLabelRule[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function saveImageLabelRule(rule: Omit<ImageLabelRule, "id"> & { id?: string }) {
  const list = getSnapshot()
  if (rule.id && list.some((r) => r.id === rule.id)) {
    save(list.map((r) => (r.id === rule.id ? { ...r, match: rule.match, label: rule.label, color: rule.color } : r)))
    return
  }
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  save([...list, { id, match: rule.match, label: rule.label, color: rule.color }].slice(0, MAX_RULES))
}

export function removeImageLabelRule(id: string) {
  save(getSnapshot().filter((r) => r.id !== id))
}

export function resetImageLabelRules() {
  try {
    localStorage.removeItem(KEY)
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

export function useImageLabelRules(): ImageLabelRule[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_RULES)
}
