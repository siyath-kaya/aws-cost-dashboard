"use client"

import { useEffect, useRef, useState } from "react"
import { format, getDaysInMonth, parseISO } from "date-fns"
import { MONTHLY_HISTORY_MONTHS, MonthlyComparison, MonthlyCost, ServiceCost } from "@/lib/types"
import { useInView } from "@/lib/useInView"
import { Skeleton } from "@/components/ui/skeleton"

interface Props {
  monthly: MonthlyComparison | null
  services: ServiceCost[] // the cards above; the chart covers the same services, in the same order
  selectedDate: string // YYYY-MM-DD
  isLoading?: boolean
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
const ACCENTS = ["#0284c7", "#9333ea", "#0d9488", "#65a30d", "#e11d48"] // same as the service cards
const TOTAL_COLOR = "#64748b" // slate-500

// Bars are the month so far; the lighter extension is the month-end run rate (month-to-date / days elapsed x days in month).
interface Tip {
  item: MonthlyCost
  projected: number
  top: number // px, relative to the chart: top edge of the hovered bar
  left: number // px, relative to the chart: pointer position
}
type HoverHandler = (e: React.PointerEvent<HTMLDivElement>, item: MonthlyCost, projected: number) => void

function Row({
  item, color, projected, delay, onHover, onLeave,
}: { item: MonthlyCost; color: string; projected: number; delay: number; onHover: HoverHandler; onLeave: () => void }) {
  const [ref, ready] = useInView<HTMLDivElement>()
  // Each row is scaled to its own largest value, so the bar-vs-average comparison is readable for cheap and costly services alike.
  const scale = Math.max(item.current, projected, item.average) * 1.1 || 1
  const pct = (n: number) => `${Math.min(100, (n / scale) * 100)}%`
  const delta = item.average > 0 ? ((projected - item.average) / item.average) * 100 : null

  return (
    <div ref={ref} className="grid items-center gap-x-4 gap-y-1 md:grid-cols-[14rem_1fr_15rem]">
      <p className="truncate text-sm font-medium" title={item.service}>{item.service}</p>

      <div
        className="relative h-5"
        onPointerMove={(e) => onHover(e, item, projected)}
        onPointerLeave={onLeave}
        role="img"
        aria-label={`${item.service}: ${usd.format(item.current)} so far this month, projected ${usd.format(projected)}, ${MONTHLY_HISTORY_MONTHS}-month average ${usd.format(item.average)}`}
      >
        <div className="absolute inset-0 rounded bg-muted/50" />
        <div
          className="absolute inset-y-0 left-0 rounded-r transition-[width] duration-1000 ease-out motion-reduce:transition-none"
          style={{ width: ready ? pct(projected) : "0%", backgroundColor: color, opacity: 0.3, transitionDelay: `${delay}ms` }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-r transition-[width] duration-1000 ease-out motion-reduce:transition-none"
          style={{ width: ready ? pct(item.current) : "0%", backgroundColor: color, transitionDelay: `${delay}ms` }}
        />
        {/* average: a line across the bar, taller than the bar */}
        <div
          className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded bg-foreground ring-2 ring-card"
          style={{ left: pct(item.average) }}
        />
      </div>

      <p className="text-xs tabular-nums text-muted-foreground md:text-right">
        <span className="font-semibold text-foreground">{usd.format(item.current)}</span> so far · avg {usd.format(item.average)}
        {delta !== null && (
          <span className={`ml-1 font-medium ${delta > 0 ? "text-red-600" : "text-emerald-600"}`}>
            ({delta > 0 ? "+" : ""}{delta.toFixed(0)}%)
          </span>
        )}
      </p>
    </div>
  )
}

export function MonthlyComparisonChart({ monthly, services, selectedDate, isLoading }: Props) {
  // One tooltip shared by all bars, so it can glide from bar to bar instead of reappearing.
  const rowsRef = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<Tip | null>(null) // last position; kept while fading out
  const [active, setActive] = useState(false) // pointer is over a bar
  const [glide, setGlide] = useState(false) // animate position changes (not the first appearance)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  const onHover: HoverHandler = (e, item, projected) => {
    clearTimeout(hideTimer.current)
    const box = rowsRef.current?.getBoundingClientRect()
    if (!box) return
    const bar = e.currentTarget.getBoundingClientRect()
    setGlide(active)
    setActive(true)
    setTip({ item, projected, top: bar.top - box.top, left: e.clientX - box.left })
  }
  // Short delay so moving between two bars doesn't count as leaving (which would skip the glide).
  const onLeave = () => {
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setActive(false), 80)
  }

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(8)].map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}
      </div>
    )
  }
  if (!monthly) {
    return <p className="text-sm text-muted-foreground">Monthly cost history could not be loaded.</p>
  }

  const byName = new Map(monthly.services.map((s) => [s.service, s]))
  const rows: { item: MonthlyCost; color: string }[] = [
    { item: monthly.total, color: TOTAL_COLOR },
    ...services.flatMap((s, i) => {
      const item = byName.get(s.service)
      return item ? [{ item, color: ACCENTS[i % ACCENTS.length] }] : []
    }),
  ]

  const date = parseISO(selectedDate)
  const factor = getDaysInMonth(date) / date.getDate()

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-foreground/70" />{format(date, "MMMM")} so far (through the {format(date, "do")})</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-foreground/30" />projected month end</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-4 w-0.5 bg-foreground" />average of the previous {MONTHLY_HISTORY_MONTHS} months</span>
        <span>Each row has its own scale · % = projected vs. average</span>
      </div>
      <div ref={rowsRef} className="relative space-y-3">
        {rows.map(({ item, color }, i) => (
          <Row
            key={item.service}
            item={item}
            color={color}
            projected={item.current * factor}
            delay={i * 40}
            onHover={onHover}
            onLeave={onLeave}
          />
        ))}
        {tip && (
          <div
            className="pointer-events-none absolute z-20 whitespace-nowrap rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md motion-reduce:!transition-none"
            style={{
              top: tip.top,
              left: tip.left,
              transform: "translate(-50%, calc(-100% - 8px))",
              opacity: active ? 1 : 0,
              transition: glide
                ? "top 250ms cubic-bezier(0.22, 1, 0.36, 1), left 120ms ease-out, opacity 150ms"
                : "opacity 150ms",
            }}
          >
            <p className="mb-1 font-medium">{tip.item.service}</p>
            <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
              <dt className="text-muted-foreground">Current (so far)</dt>
              <dd className="text-right font-medium">{usd.format(tip.item.current)}</dd>
              <dt className="text-muted-foreground">Average ({MONTHLY_HISTORY_MONTHS} mo)</dt>
              <dd className="text-right font-medium">{usd.format(tip.item.average)}</dd>
              <dt className="text-muted-foreground">Projected</dt>
              <dd className="text-right font-medium">{usd.format(tip.projected)}</dd>
            </dl>
          </div>
        )}
      </div>
    </div>
  )
}
