"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { PodMonitorSettings } from "@/components/PodMonitorSettings"
import {
  DEFAULT_SETTINGS,
  GAUGE_MAX_FACTOR,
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

type Field = "infraLow" | "infraHigh" | "bedrockLow" | "bedrockHigh" | "historyDays"

const GROUPS = [
  { title: "Infra cost gauge", low: "infraLow" as Field, high: "infraHigh" as Field },
  { title: "Bedrock cost gauge", low: "bedrockLow" as Field, high: "bedrockHigh" as Field },
]

export default function SettingsPage() {
  const saved = useGaugeSettings()
  const savedDays = useHistoryDays()
  // Only what the user has typed; everything else shows the saved value.
  const [draft, setDraft] = useState<Partial<Record<Field, string>>>({})
  const [message, setMessage] = useState<string | null>(null)

  const current: Record<Field, string> = {
    infraLow: String(saved.infra.low),
    infraHigh: String(saved.infra.high),
    bedrockLow: String(saved.bedrock.low),
    bedrockHigh: String(saved.bedrock.high),
    historyDays: String(savedDays),
  }
  const text = (f: Field) => draft[f] ?? current[f]
  const num = (f: Field) => (text(f).trim() === "" ? NaN : Number(text(f)))

  const errors: string[] = []
  for (const g of GROUPS) {
    const low = num(g.low)
    const high = num(g.high)
    if (!Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high < 0) {
      errors.push(`${g.title}: enter both limits as numbers of 0 or more.`)
    } else if (high <= low) {
      errors.push(`${g.title}: the higher limit must be greater than the lower limit.`)
    }
  }

  if (!isValidHistoryDays(num("historyDays"))) {
    errors.push(`Service trend: enter a whole number of days from ${MIN_HISTORY_DAYS} to ${MAX_HISTORY_DAYS}.`)
  }

  const dirty = Object.keys(draft).length > 0

  const onChange = (f: Field, v: string) => {
    setDraft((d) => ({ ...d, [f]: v }))
    setMessage(null)
  }

  const onSave = () => {
    if (errors.length) return
    saveGaugeSettings({
      infra: { low: num("infraLow"), high: num("infraHigh") },
      bedrock: { low: num("bedrockLow"), high: num("bedrockHigh") },
    })
    saveHistoryDays(num("historyDays"))
    setDraft({})
    setMessage("Settings saved.")
  }

  const onReset = () => {
    resetGaugeSettings()
    resetHistoryDays()
    setDraft({})
    setMessage("Settings reset to defaults.")
  }

  return (
    <div className="p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
          <p className="text-muted-foreground mt-1">
            Daily cost limits for the gauges and the sparkline history on the Infra Costs page. Each gauge runs from $0 to the
            higher limit + {Math.round((GAUGE_MAX_FACTOR - 1) * 100)}%.
          </p>
        </div>

        {GROUPS.map((g) => (
          <Card key={g.title}>
            <CardHeader>
              <CardTitle>{g.title}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                  Lower limit (USD / day)
                </span>
                <Input type="number" min={0} step="any" inputMode="decimal" value={text(g.low)} onChange={(e) => onChange(g.low, e.target.value)} />
                <span className="block text-xs font-normal text-muted-foreground">Below this the gauge is green.</span>
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-amber-600" />
                  Higher limit (USD / day)
                </span>
                <Input type="number" min={0} step="any" inputMode="decimal" value={text(g.high)} onChange={(e) => onChange(g.high, e.target.value)} />
                <span className="block text-xs font-normal text-muted-foreground">Between the limits is amber; above this it turns red.</span>
              </label>
            </CardContent>
          </Card>
        ))}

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
          <Button variant="outline" onClick={onReset}>
            Reset to defaults ({DEFAULT_SETTINGS.infra.low}/{DEFAULT_SETTINGS.infra.high},{" "}
            {DEFAULT_SETTINGS.bedrock.low}/{DEFAULT_SETTINGS.bedrock.high})
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Settings are stored in this browser.</p>

        <PodMonitorSettings />
      </div>
    </div>
  )
}
