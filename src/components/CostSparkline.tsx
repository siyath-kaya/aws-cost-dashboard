"use client"

import { useState } from "react"
import { format, parseISO } from "date-fns"
import { DailyCost } from "@/lib/types"
import { useInView } from "@/lib/useInView"

interface CostSparklineProps {
  data: DailyCost[]
  color: string // hex color for the line, area and marker
  delay?: number // ms, to stagger the draw-in across cards
  heightClass?: string // Tailwind height of the plot area
  gridLines?: boolean // horizontal lines + labels at cost levels (for the enlarged card)
  averageLine?: boolean // dashed line at the average daily cost, with a label (for the enlarged card)
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const W = 100
const H = 40
const PAD = 4

// Line chart of daily cost. The y-axis fits the series' own min/max so the *change* is visible;
// the tooltip gives exact values. Hover (or touch) moves a crosshair and shows date + cost.
export function CostSparkline({ data, color, delay = 0, heightClass = "h-14", gridLines = false, averageLine = false }: CostSparklineProps) {
  const [hover, setHover] = useState<number | null>(null)
  // Reveal the line left to right once the graph scrolls into view.
  const [ref, ready] = useInView<HTMLDivElement>()
  if (!data || data.length < 2) return null

  const costs = data.map((d) => d.cost)
  const min = Math.min(...costs)
  const max = Math.max(...costs)
  const span = max - min || 1
  const x = (i: number) => (i / (data.length - 1)) * W
  const y = (c: number) => (max === min ? H / 2 : H - PAD - ((c - min) / span) * (H - 2 * PAD))
  const path = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(2)},${y(d.cost).toFixed(2)}`).join(" ")

  const area = `${path} L${W},${H} L0,${H} Z`

  const active = hover ?? data.length - 1
  const activePoint = data[active]
  const pct = (active / (data.length - 1)) * 100
  const topPct = (y(activePoint.cost) / H) * 100

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    setHover(Math.round(frac * (data.length - 1)))
  }

  // Evenly spaced cost levels from the series' low to its high.
  const levels = max === min ? [min] : Array.from({ length: 5 }, (_, k) => min + ((max - min) * k) / 4)

  const average = costs.reduce((s, c) => s + c, 0) / costs.length

  const first = data[0]
  const last = data[data.length - 1]

  return (
    <div ref={ref}>
      <div className={`relative transition-[height] duration-300 ease-out motion-reduce:transition-none ${heightClass}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-full w-full overflow-visible transition-[clip-path] duration-1000 ease-out motion-reduce:transition-none"
          style={{
            // negative insets keep the 2px stroke from being clipped at the edges
            clipPath: ready ? "inset(-4px -4px -4px -4px)" : "inset(-4px 100% -4px -4px)",
            transitionDelay: `${delay}ms`,
          }}
          role="img"
          aria-label={`Daily cost from ${first.date} to ${last.date}: ${usd.format(first.cost)} to ${usd.format(last.cost)}, low ${usd.format(min)}, high ${usd.format(max)}`}
        >
          {gridLines &&
            levels.map((c) => (
              <line key={c} x1={0} x2={W} y1={y(c)} y2={y(c)} className="stroke-border" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            ))}
          <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <path d={area} fill={color} fillOpacity={0.15} stroke="none" />
          {averageLine && (
            <line x1={0} x2={W} y1={y(average)} y2={y(average)} className="stroke-foreground/70" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
          )}
          <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {hover !== null && (
            <line x1={x(active)} x2={x(active)} y1={0} y2={H} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {gridLines &&
          levels.map((c) => (
            <span
              key={c}
              className="pointer-events-none absolute left-0 -translate-y-1/2 rounded bg-card/80 dark:bg-muted/80 px-1 text-[10px] tabular-nums text-muted-foreground animate-in fade-in-0 duration-300"
              style={{ top: `${(y(c) / H) * 100}%` }}
            >
              {usd.format(c)}
            </span>
          ))}
        {averageLine && (
          <span
            className="pointer-events-none absolute right-0 -translate-y-full rounded bg-card/80 dark:bg-muted/80 px-1 text-[10px] font-medium tabular-nums text-foreground/80 animate-in fade-in-0 duration-300"
            style={{ top: `${(y(average) / H) * 100}%` }}
          >
            Avg {usd.format(average)}
          </span>
        )}
        {/* Marker as HTML so it stays round despite the stretched SVG; 8px with a 2px surface ring. */}
        <span
          className={`pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ${gridLines ? "ring-card dark:ring-muted" : "ring-card"} transition-opacity duration-300 motion-reduce:transition-none`}
          style={{
            left: `${pct}%`,
            top: `${topPct}%`,
            backgroundColor: color,
            opacity: ready ? 1 : 0,
            transitionDelay: `${delay + 800}ms`,
          }}
        />
        {hover !== null && (
          <div
            className="pointer-events-none absolute bottom-full z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
            style={{ left: `${Math.min(75, Math.max(25, pct))}%` }}
          >
            <span className="text-muted-foreground">{format(parseISO(activePoint.date), "MMM d")}</span>{" "}
            <span className="font-medium tabular-nums">{usd.format(activePoint.cost)}</span>
          </div>
        )}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{format(parseISO(first.date), "MMM d")}</span>
        <span>{data.length}d</span>
        <span>{format(parseISO(last.date), "MMM d")}</span>
      </div>
    </div>
  )
}
