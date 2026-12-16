"use client"

import { useId } from "react"
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts"
import { DailyCost } from "@/lib/types"
import { useInView } from "@/lib/useInView"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

interface MonthTrendChartProps {
  days: DailyCost[] // daily cost from the 1st of the month through the selected day
  selectedDate: string // YYYY-MM-DD
  limit: number // monthly limit (higher daily limit x 30)
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

const SKY = "#0284c7" // sky-600: loading placeholder
const RED = "#dc2626" // red-600: limit

const compact = (v: number) => (v >= 1000 ? `$${Math.round(v / 100) / 10}k` : `$${Math.round(v)}`)

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// Least-squares line through (day, cumulative cost). Needs two or more days.
function linearTrend(points: { day: number; total: number }[]) {
  const n = points.length
  if (n < 2) return null
  const mx = points.reduce((s, p) => s + p.day, 0) / n
  const my = points.reduce((s, p) => s + p.total, 0) / n
  const sxx = points.reduce((s, p) => s + (p.day - mx) ** 2, 0)
  if (sxx === 0) return null
  const slope = points.reduce((s, p) => s + (p.day - mx) * (p.total - my), 0) / sxx
  const intercept = my - slope * mx
  return { at: (day: number) => Math.max(0, intercept + slope * day) }
}

// Chart colours come from the --chart-N theme variables.
const config = {
  total: { label: "Cumulative cost", color: "var(--chart-1)" },
  trend: { label: "Trend", color: "var(--chart-2)" },
} satisfies ChartConfig

// Cumulative infra cost across the month as a gradient-filled area chart (shadcn chart on Recharts), with a
// dashed reference line at the monthly limit and a linear trend line (least squares through the cumulative
// cost) extended to the last day of the month. Mounted once it scrolls into view so the draw-in animation
// plays: the area first, then the trend line.
export function MonthTrendChart({ days, selectedDate, limit }: MonthTrendChartProps) {
  const [viewRef, ready] = useInView<HTMLDivElement>()
  const gradientId = useId().replace(/:/g, "")

  const [year, month] = selectedDate.split("-").map(Number)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()

  const points = days.reduce<{ day: number; date: string; daily: number; total: number }[]>((acc, d, i) => {
    acc.push({ day: i + 1, date: d.date, daily: d.cost, total: (acc[i - 1]?.total ?? 0) + d.cost })
    return acc
  }, [])
  const total = points[points.length - 1]?.total ?? 0
  const trend = linearTrend(points)
  const trendEnd = trend ? trend.at(daysInMonth) : null

  // One row per day of the month: the cumulative cost exists up to the selected day, the trend for every day.
  const rows = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1
    const p = points[i]
    return {
      day,
      total: p ? Math.round(p.total * 100) / 100 : null,
      trend: trend ? Math.round(trend.at(day) * 100) / 100 : null,
    }
  })

  const yMax = Math.max(limit, total, trendEnd ?? 0) * 1.1 || 1
  const xTicks = [1, ...Array.from({ length: Math.floor(daysInMonth / 5) }, (_, i) => (i + 1) * 5), daysInMonth].filter(
    (d, i, a) => a.indexOf(d) === i && (d === 1 || d === daysInMonth || daysInMonth - d >= 3),
  )
  const pctOfLimit = limit > 0 ? Math.round((total / limit) * 100) : 0
  const trendOver = trendEnd !== null && trendEnd > limit

  return (
    <div ref={viewRef} className="flex h-full min-h-0 flex-col gap-2">
      {/* same title style and left alignment as the Pod status card */}
      <div>
        <h3 className="text-base leading-snug font-medium">Infra cost this month</h3>
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {usd2.format(total)} so far · {pctOfLimit}% of the {usd.format(limit)} limit
          {trendEnd !== null && (
            <>
              {" "}· trend {trendOver ? "exceeds the limit at" : "reaches"}{" "}
              <span className={trendOver ? "font-medium text-red-600 dark:text-red-400" : "font-medium"}>{usd.format(trendEnd)}</span> by month end
            </>
          )}
        </p>
      </div>

      <div className="relative min-h-[140px] flex-1">
        <div className="absolute inset-0">
          {ready && (
            <ChartContainer
              config={config}
              className="aspect-auto h-full w-full"
              role="img"
              aria-label={`Cumulative infra cost for ${MONTHS[month - 1]} ${year}: ${usd2.format(total)} against a limit of ${usd.format(limit)}`}
            >
              <ComposedChart data={rows} margin={{ top: 14, right: 16, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-total)" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="var(--color-total)" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="day" ticks={xTicks} tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(d: number) => (d === 1 ? `${MONTHS[month - 1]} 1` : String(d))} />
                <YAxis domain={[0, yMax]} tickCount={5} width={48} tickLine={false} axisLine={false} tickFormatter={compact} />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      labelFormatter={(label) => `${MONTHS[month - 1]} ${label}`}
                      formatter={(value) => usd2.format(Number(value))}
                    />
                  }
                />
                <Area
                  dataKey="total"
                  type="natural"
                  fill={`url(#${gradientId})`}
                  fillOpacity={0.4}
                  stroke="var(--color-total)"
                  strokeWidth={2}
                  connectNulls={false}
                  animationBegin={300}
                  animationDuration={1300}
                />
                <ReferenceLine
                  y={limit}
                  stroke={RED}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  label={{ value: `Limit ${usd.format(limit)}`, position: "insideTopLeft", fill: RED, fontSize: 10 }}
                />
                {trend && (
                  <Line
                    dataKey="trend"
                    type="linear"
                    stroke="var(--color-trend)"
                    strokeWidth={1.75}
                    dot={false}
                    activeDot={false}
                    animationBegin={1300}
                    animationDuration={1000}
                  />
                )}
              </ComposedChart>
            </ChartContainer>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded" style={{ background: "var(--chart-1)" }} />
          Cumulative infra cost
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded" style={{ background: "var(--chart-2)" }} />
          Trend
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed" style={{ borderColor: RED }} />
          Limit (higher limit × 30)
        </span>
      </div>
    </div>
  )
}

// Placeholder with the same structure as the chart (title, plot box, legend) so nothing jumps when the
// data arrives. While waiting, the gridlines pulse and a stand-in cost line sweeps across on a loop.
export function MonthTrendChartSkeleton() {
  const uid = useId()
  // a plausible rising curve in a 560 x 250 box
  const curve = "M 52 214 C 120 206, 170 196, 230 170 S 330 120, 400 96 S 480 60, 544 44"
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" role="status" aria-label="Loading the month's cost chart">
      <div className="space-y-2">
        <div className="h-5 w-44 animate-pulse rounded-md bg-muted" />
        <div className="h-3.5 w-72 max-w-full animate-pulse rounded-md bg-muted" />
      </div>
      <div className="relative min-h-[140px] flex-1">
        <svg viewBox="0 0 560 250" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <clipPath id={`${uid}-sweep`}>
              <rect x={46} y={0} width={514} height={250} className="chart-loading-sweep" />
            </clipPath>
          </defs>
          <g className="animate-pulse motion-reduce:animate-none">
            {[0, 1, 2, 3, 4].map((k) => (
              <line key={k} x1={52} x2={544} y1={14 + k * 53} y2={14 + k * 53} stroke="currentColor" strokeOpacity={0.1} vectorEffect="non-scaling-stroke" />
            ))}
          </g>
          <line x1={52} x2={544} y1={62} y2={62} stroke={RED} strokeOpacity={0.35} strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
          <g className="chart-loading-fade">
            <g clipPath={`url(#${uid}-sweep)`}>
              <path d={`${curve} L 544 214 L 52 214 Z`} fill={SKY} fillOpacity={0.15} />
              <path d={curve} fill="none" stroke={SKY} strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </g>
          </g>
        </svg>
      </div>
      <div className="mx-auto h-3.5 w-64 max-w-full animate-pulse rounded-md bg-muted" />
    </div>
  )
}
