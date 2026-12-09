"use client"

import { useId } from "react"
import { GaugeLimits, gaugeMax } from "@/lib/gaugeSettings"
import { useInView } from "@/lib/useInView"
import { Badge } from "@/components/ui/badge"

interface RadialGaugeProps {
  label: string
  value: number
  limits: GaugeLimits
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

// Same zones, colours and wording as LinearGauge.
const ZONES = {
  ok: { color: "#059669", badge: "bg-success/15 text-success", label: "Below lower limit" }, // emerald-600
  warn: { color: "#d97706", badge: "bg-warning/15 text-warning", label: "Between limits" }, // amber-600
  over: { color: "#dc2626", badge: "bg-red-600/15 text-red-600 dark:text-red-400", label: "Over higher limit" }, // red-600
}

// Dial geometry: a 240 degree arc, open at the bottom, from $0 (lower left) to the gauge max (lower right).
const W = 260
const H = 230
const CX = W / 2
const CY = H / 2
const R = 88
const STROKE = 16
const START = 150 // degrees, clockwise from 3 o'clock (SVG y points down)
const SWEEP = 240

const rad = (deg: number) => (deg * Math.PI) / 180
const angle = (p: number) => START + p * SWEEP // p is 0..1 along the dial
// Rounded: Math.cos/sin can differ in the last digits between the server and the browser, which would
// make the server-rendered SVG attributes mismatch on hydration.
const round = (n: number) => Math.round(n * 100) / 100
const point = (p: number, radius = R) => ({
  x: round(CX + radius * Math.cos(rad(angle(p)))),
  y: round(CY + radius * Math.sin(rad(angle(p)))),
})

function arc(p0: number, p1: number) {
  const a = point(p0)
  const b = point(p1)
  const large = (p1 - p0) * SWEEP > 180 ? 1 : 0
  return `M ${a.x} ${a.y} A ${R} ${R} 0 ${large} 1 ${b.x} ${b.y}`
}

// Radial version of LinearGauge: the same $0 to (higher limit + 30%) scale split into three zones,
// solid up to the day's cost and dimmed beyond it, with a needle at the value.
export function RadialGauge({ label, value, limits }: RadialGaugeProps) {
  const [ref, ready] = useInView<HTMLDivElement>()
  const maskId = useId()

  const { low, high } = limits
  const max = gaugeMax(limits)
  const frac = (n: number) => Math.min(1, Math.max(0, n / max))
  const lowF = frac(low)
  const highF = frac(high)
  const valueF = frac(value)
  const shown = ready ? valueF : 0

  const zone = value < low ? ZONES.ok : value <= high ? ZONES.warn : ZONES.over

  const zones = [
    { color: ZONES.ok.color, from: 0, to: lowF },
    { color: ZONES.warn.color, from: lowF, to: highF },
    { color: ZONES.over.color, from: highF, to: 1 },
  ].filter((z) => z.to > z.from)

  // Tick labels sit just outside the ring, anchored away from the dial.
  const ticks = [
    { f: 0, text: "$0" },
    { f: lowF, text: usd.format(low) },
    { f: highF, text: usd.format(high) },
    { f: 1, text: usd.format(max) },
  ].map((t) => {
    const p = point(t.f, R + STROKE / 2 + 8)
    const cos = Math.cos(rad(angle(t.f)))
    return { ...t, x: p.x, y: p.y, anchor: Math.abs(cos) < 0.25 ? "middle" : cos > 0 ? "start" : "end" }
  })

  return (
    <div ref={ref} className="space-y-2">
      <h3 className="text-center text-xl font-medium">{label}</h3>
      <div
        role="meter"
        aria-label={`${label}: ${usd.format(value)}. ${zone.label}.`}
        aria-valuemin={0}
        aria-valuemax={Math.round(max)}
        aria-valuenow={Math.round(Math.min(value, max))}
        className="relative mx-auto w-[255px] max-w-full"
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" aria-hidden="true">
          <defs>
            {/* reveals the solid zones up to the value; the dash offset animates when the gauge scrolls into view */}
            <mask id={maskId}>
              <path
                d={arc(0, 1)}
                pathLength={100}
                fill="none"
                stroke="white"
                strokeWidth={STROKE + 4}
                strokeDasharray={100}
                strokeDashoffset={100 - shown * 100}
                className="transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none"
              />
            </mask>
          </defs>

          {/* dimmed zones */}
          {zones.map((z) => (
            <path key={`dim-${z.color}`} d={arc(z.from, z.to)} fill="none" stroke={z.color} strokeWidth={STROKE} opacity={0.25} />
          ))}
          {/* solid zones, masked to the value */}
          <g mask={`url(#${maskId})`}>
            {zones.map((z) => (
              <path key={z.color} d={arc(z.from, z.to)} fill="none" stroke={z.color} strokeWidth={STROKE} />
            ))}
          </g>

          {/* needle: a short radial line drawn at 3 o'clock, rotated into place */}
          <g
            className="transition-transform duration-1000 ease-out motion-reduce:transition-none"
            style={{ transformOrigin: `${CX}px ${CY}px`, transform: `rotate(${angle(shown)}deg)` }}
          >
            <line x1={CX + R - STROKE / 2 - 5} y1={CY} x2={CX + R + STROKE / 2 + 5} y2={CY} stroke="var(--foreground)" strokeWidth={3} strokeLinecap="round" />
          </g>

          {ticks.map((t) => (
            <text key={t.text + t.f} x={t.x} y={t.y} textAnchor={t.anchor as "start" | "middle" | "end"} dominantBaseline="middle" className="fill-muted-foreground text-[10px] tabular-nums">
              {t.text}
            </text>
          ))}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5">
          <span className="text-2xl font-semibold tabular-nums">{usd.format(value)}</span>
          <Badge variant="secondary" className={zone.badge}>{zone.label}</Badge>
        </div>
      </div>
    </div>
  )
}
