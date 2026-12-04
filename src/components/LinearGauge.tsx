"use client"

import { GaugeLimits, gaugeMax } from "@/lib/gaugeSettings"
import { useInView } from "@/lib/useInView"
import { Badge } from "@/components/ui/badge"

interface LinearGaugeProps {
  label: string
  value: number
  limits: GaugeLimits
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

// Full class names so Tailwind generates them.
const ZONES = {
  ok: { bar: "bg-emerald-600", badge: "bg-success/15 text-success", label: "Below lower limit" },
  warn: { bar: "bg-amber-600", badge: "bg-warning/15 text-warning", label: "Between limits" },
  over: { bar: "bg-red-600", badge: "bg-red-600/15 text-red-600 dark:text-red-400", label: "Over higher limit" },
}

// Horizontal gauge from $0 to (higher limit x 130%). The bar is split into three zones;
// the part up to the day's cost is solid and the rest is dimmed.
export function LinearGauge({ label, value, limits }: LinearGaugeProps) {
  // Starts empty and fills (via CSS transition) once the gauge scrolls into view.
  const [ref, ready] = useInView<HTMLDivElement>()

  const { low, high } = limits
  const max = gaugeMax(limits)
  const pct = (n: number) => Math.min(100, Math.max(0, (n / max) * 100))
  const lowPct = pct(low)
  const highPct = pct(high)
  const valuePct = ready ? pct(value) : 0

  const zone = value < low ? ZONES.ok : value <= high ? ZONES.warn : ZONES.over

  const segments = [
    { cls: ZONES.ok.bar, left: 0, width: lowPct },
    { cls: ZONES.warn.bar, left: lowPct, width: highPct - lowPct },
    { cls: ZONES.over.bar, left: highPct, width: 100 - highPct },
  ]

  return (
    <div ref={ref} className="space-y-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-xl font-medium">{label}</span>
        <span className="flex items-center gap-2">
          <span className="text-xl font-semibold tabular-nums">{usd.format(value)}</span>
          <Badge variant="secondary" className={zone.badge}>{zone.label}</Badge>
        </span>
      </div>

      <div
        role="meter"
        aria-label={`${label}: ${usd.format(value)}. ${zone.label}.`}
        aria-valuemin={0}
        aria-valuemax={Math.round(max)}
        aria-valuenow={Math.round(Math.min(value, max))}
        className="relative h-4"
      >
        <div className="absolute inset-0 overflow-hidden rounded-full">
          {/* dimmed zones */}
          {segments.map((s) => (
            <div key={s.cls} className={`absolute inset-y-0 opacity-25 ${s.cls}`} style={{ left: `${s.left}%`, width: `${s.width}%` }} />
          ))}
          {/* solid zones, clipped to the value */}
          <div
            className="absolute inset-0 transition-[clip-path] duration-1000 ease-out motion-reduce:transition-none"
            style={{ clipPath: `inset(0 ${100 - valuePct}% 0 0)` }}
          >
            {segments.map((s) => (
              <div key={s.cls} className={`absolute inset-y-0 ${s.cls}`} style={{ left: `${s.left}%`, width: `${s.width}%` }} />
            ))}
          </div>
        </div>
        {/* marker: 2px line with a 2px surface ring, taller than the bar */}
        <div
          className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded bg-foreground ring-2 ring-card transition-[left] duration-1000 ease-out motion-reduce:transition-none"
          style={{ left: `${valuePct}%` }}
        />
      </div>

      <div className="relative h-4 text-[11px] text-muted-foreground tabular-nums">
        <span className="absolute left-0">$0</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${lowPct}%` }}>{usd.format(low)}</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${highPct}%` }}>{usd.format(high)}</span>
        <span className="absolute right-0">{usd.format(max)}</span>
      </div>
    </div>
  )
}
