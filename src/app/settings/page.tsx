"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  DEFAULT_SETTINGS,
  GAUGE_MAX_FACTOR,
  resetGaugeSettings,
  saveGaugeSettings,
  useGaugeSettings,
} from "@/lib/gaugeSettings"

type Field = "infraLow" | "infraHigh" | "bedrockLow" | "bedrockHigh"

const GROUPS = [
  { title: "Infra cost gauge", low: "infraLow" as Field, high: "infraHigh" as Field },
  { title: "Bedrock cost gauge", low: "bedrockLow" as Field, high: "bedrockHigh" as Field },
]

export default function SettingsPage() {
  const saved = useGaugeSettings()
  // Only what the user has typed; everything else shows the saved value.
  const [draft, setDraft] = useState<Partial<Record<Field, string>>>({})
  const [message, setMessage] = useState<string | null>(null)

  const current: Record<Field, string> = {
    infraLow: String(saved.infra.low),
    infraHigh: String(saved.infra.high),
    bedrockLow: String(saved.bedrock.low),
    bedrockHigh: String(saved.bedrock.high),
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
    setDraft({})
    setMessage("Settings saved.")
  }

  const onReset = () => {
    resetGaugeSettings()
    setDraft({})
    setMessage("Limits reset to defaults.")
  }

  return (
    <div className="p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
          <p className="text-muted-foreground mt-1">
            Daily cost limits for the gauges on the Infra Costs page. Each gauge runs from $0 to the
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
        <p className="text-xs text-muted-foreground">Limits are stored in this browser.</p>
      </div>
    </div>
  )
}
