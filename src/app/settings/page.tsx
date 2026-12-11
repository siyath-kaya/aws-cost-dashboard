"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { PodMonitorSettings } from "@/components/PodMonitorSettings"
import {
  GAUGE_MAX_FACTOR,
  GaugeSettings,
  LimitMode,
  daysInMonth,
  resetGaugeSettings,
  saveGaugeSettings,
  useGaugeSettings,
} from "@/lib/gaugeSettings"
import {
  DEFAULT_HISTORY_DAYS,
  MAX_HISTORY_DAYS,
  MIN_HISTORY_DAYS,
  isValidHistoryDays,
  resetHistoryDays,
  saveHistoryDays,
  useHistoryDays,
} from "@/lib/historySettings"

type Group = "infra" | "bedrock"
type Bound = "low" | "high"
// Typed values are tracked per mode, so what was entered for daily isn't lost when switching to monthly.
type FieldKey = `${LimitMode}.${Group}.${Bound}` | "historyDays"

const GROUPS: { key: Group; title: string }[] = [
  { key: "infra", title: "Infra cost gauge" },
  { key: "bedrock", title: "Bedrock cost gauge" },
]
const MODES: LimitMode[] = ["daily", "monthly"]
const UNIT: Record<LimitMode, string> = { daily: "USD / day", monthly: "USD / month" }

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

export default function SettingsPage() {
  const saved = useGaugeSettings()
  const savedDays = useHistoryDays()
  // Only what the user has changed; everything else shows the saved value.
  const [draft, setDraft] = useState<Partial<Record<FieldKey, string>>>({})
  const [draftMode, setDraftMode] = useState<LimitMode | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const mode = draftMode ?? saved.mode

  const text = (k: FieldKey): string => {
    if (draft[k] !== undefined) return draft[k]!
    if (k === "historyDays") return String(savedDays)
    const [m, g, b] = k.split(".") as [LimitMode, Group, Bound]
    return String(saved[m][g][b])
  }
  const num = (k: FieldKey) => (text(k).trim() === "" ? NaN : Number(text(k)))

  // Every mode is validated, so a typo made before switching the toggle can't be saved by accident.
  const errors: string[] = []
  for (const m of MODES) {
    for (const g of GROUPS) {
      const low = num(`${m}.${g.key}.low`)
      const high = num(`${m}.${g.key}.high`)
      const where = `${g.title} (${m})`
      if (!Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high < 0) {
        errors.push(`${where}: enter both limits as numbers of 0 or more.`)
      } else if (high <= low) {
        errors.push(`${where}: the higher limit must be greater than the lower limit.`)
      }
    }
  }
  if (!isValidHistoryDays(num("historyDays"))) {
    errors.push(`Service trend: enter a whole number of days from ${MIN_HISTORY_DAYS} to ${MAX_HISTORY_DAYS}.`)
  }

  const dirty = Object.keys(draft).length > 0 || draftMode !== null

  const onChange = (k: FieldKey, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }))
    setMessage(null)
  }

  const onMode = (m: LimitMode) => {
    setDraftMode(m === saved.mode ? null : m)
    setMessage(null)
  }

  const onSave = () => {
    if (errors.length) return
    const set = (m: LimitMode) => ({
      infra: { low: num(`${m}.infra.low`), high: num(`${m}.infra.high`) },
      bedrock: { low: num(`${m}.bedrock.low`), high: num(`${m}.bedrock.high`) },
    })
    const next: GaugeSettings = { mode, daily: set("daily"), monthly: set("monthly") }
    saveGaugeSettings(next)
    saveHistoryDays(num("historyDays"))
    setDraft({})
    setDraftMode(null)
    setMessage("Settings saved.")
  }

  const onReset = () => {
    resetGaugeSettings()
    resetHistoryDays()
    setDraft({})
    setDraftMode(null)
    setMessage("Settings reset to defaults.")
  }

  // Preview of how monthly limits turn into daily ones, for the month we are in now.
  const today = new Date()
  const monthLabel = today.toLocaleString("en-US", { month: "long", year: "numeric" })
  const monthDays = daysInMonth(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`)

  return (
    <div className="p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
          <p className="text-muted-foreground mt-1">
            Cost limits for the gauges and the sparkline history on the Infra Costs page. Each gauge runs from $0 to the
            daily higher limit + {Math.round((GAUGE_MAX_FACTOR - 1) * 100)}%.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Limit type</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Limit type">
              {MODES.map((m) => (
                <Button key={m} size="sm" variant={mode === m ? "default" : "ghost"} aria-pressed={mode === m} onClick={() => onMode(m)}>
                  {m === "daily" ? "Daily" : "Monthly"}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {mode === "daily"
                ? "Enter limits per day. The month chart's limit is the daily higher limit × 30."
                : "Enter limits for the whole month. The gauges use each limit divided by the number of days in the billed month (28 to 31), and the month chart uses the monthly higher limit as entered."}
            </p>
          </CardContent>
        </Card>

        {GROUPS.map((g) => {
          const low = num(`${mode}.${g.key}.low`)
          const high = num(`${mode}.${g.key}.high`)
          const valid = Number.isFinite(low) && Number.isFinite(high) && low >= 0 && high > low
          return (
            <Card key={g.key}>
              <CardHeader>
                <CardTitle>{g.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-medium">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-600" />
                      Lower limit ({UNIT[mode]})
                    </span>
                    <Input type="number" min={0} step="any" inputMode="decimal" value={text(`${mode}.${g.key}.low`)} onChange={(e) => onChange(`${mode}.${g.key}.low`, e.target.value)} />
                    <span className="block text-xs font-normal text-muted-foreground">Below this the gauge is green.</span>
                  </label>
                  <label className="space-y-1.5 text-sm font-medium">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-amber-600" />
                      Higher limit ({UNIT[mode]})
                    </span>
                    <Input type="number" min={0} step="any" inputMode="decimal" value={text(`${mode}.${g.key}.high`)} onChange={(e) => onChange(`${mode}.${g.key}.high`, e.target.value)} />
                    <span className="block text-xs font-normal text-muted-foreground">Between the limits is amber; above this it turns red.</span>
                  </label>
                </div>
                {mode === "monthly" && valid && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Daily limits for {monthLabel} ({monthDays} days): {usd.format(low / monthDays)} lower, {usd.format(high / monthDays)} higher.
                  </p>
                )}
              </CardContent>
            </Card>
          )
        })}

        <Card>
          <CardHeader>
            <CardTitle>Service trend</CardTitle>
          </CardHeader>
          <CardContent>
            <label className="space-y-1.5 text-sm font-medium sm:max-w-xs block">
              <span>History shown on service cards (days)</span>
              <Input type="number" min={MIN_HISTORY_DAYS} max={MAX_HISTORY_DAYS} step={1} inputMode="numeric" value={text("historyDays")} onChange={(e) => onChange("historyDays", e.target.value)} />
              <span className="block text-xs font-normal text-muted-foreground">
                Days ending on the selected date, {MIN_HISTORY_DAYS}-{MAX_HISTORY_DAYS} (default {DEFAULT_HISTORY_DAYS}).
              </span>
            </label>
          </CardContent>
        </Card>

        {dirty && errors.length > 0 && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 p-4 text-sm text-destructive space-y-1">
            {errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
        )}
        {message && <p className="text-sm text-emerald-600">{message}</p>}

        <div className="flex gap-2">
          <Button onClick={onSave} disabled={!dirty || errors.length > 0}>Save</Button>
          <Button variant="outline" onClick={onReset}>Reset to defaults</Button>
        </div>
        <p className="text-xs text-muted-foreground">Settings are stored in this browser.</p>

        <PodMonitorSettings />
      </div>
    </div>
  )
}
