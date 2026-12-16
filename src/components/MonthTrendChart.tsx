"use client"

import { useEffect, useId, useRef, useState } from "react"
import { DailyCost } from "@/lib/types"
import { useInView } from "@/lib/useInView"

interface MonthTrendChartProps {
  days: DailyCost[] // daily cost from the 1st of the month through the selected day
  selectedDate: string // YYYY-MM-DD
  limit: number // monthly limit (higher daily limit x 30)
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

const PAD = { l: 52, r: 16, t: 14, b: 24 }
const SKY = "#0284c7" // sky-600: cumulative cost
const RED = "#dc2626" // red-600: limit
const AMBER = "#d97706" // amber-600: trend

// Rounded so server and browser render identical SVG attributes (no hydration mismatch).
const r = (n: number) => Math.round(n * 100) / 100

const compact = (v: number) => (v >= 1000 ? `$${r(v / 1000)}k` : `$${Math.round(v)}`)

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

// Cumulative infra cost across the month, with a dashed line at the monthly limit and a linear trend
// line (least squares through the cumulative cost) extended to the last day of the month. Fills
// whatever box it is given: the SVG is drawn at the box's pixel size so text and strokes never stretch.
export function MonthTrendChart({ days, selectedDate, limit }: MonthTrendChartProps) {
  const [viewRef, inView] = useInView<HTMLDivElement>()
  const boxRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [painted, setPainted] = useState(false)
  const uid = useId()

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The SVG only exists once the box has been measured. On a wide screen the card is already in view by
  // then, so without this the elements would first render in their final state and never transition.
  // Wait until the starting (hidden) state has actually been painted, then let the animations run.
  const measured = size.w > 0 && size.h > 0
  useEffect(() => {
    if (!measured || painted) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPainted(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [measured, painted])
  const ready = inView && painted

  const [year, month] = selectedDate.split("-").map(Number)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()

  const points = days.reduce<{ day: number; date: string; daily: number; total: number }[]>((acc, d, i) => {
    acc.push({ day: i + 1, date: d.date, daily: d.cost, total: (acc[i - 1]?.total ?? 0) + d.cost })
    return acc
  }, [])
  const total = points[points.length - 1]?.total ?? 0
  const trend = linearTrend(points)
  const trendEnd = trend ? trend.at(daysInMonth) : null

  const yMax = Math.max(limit, total, trendEnd ?? 0) * 1.1 || 1
  const { w: W, h: H } = size
  const plotW = W - PAD.l - PAD.r
  const plotH = H - PAD.t - PAD.b
  const x = (day: number) => r(PAD.l + ((day - 1) / (daysInMonth - 1)) * plotW)
  const y = (v: number) => r(PAD.t + (1 - v / yMax) * plotH)

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"} ${x(p.day)} ${y(p.total)}`).join(" ")
  const last = points[points.length - 1]
  const area = last ? `${line} L ${x(last.day)} ${y(0)} L ${x(1)} ${y(0)} Z` : ""

  const yTicks = [0, 1, 2, 3, 4].map((k) => (yMax * k) / 4)
  // 1, 5, 10, ... and the last day; drop a multiple of 5 that would crowd the last label.
  const xTicks = [1, ...Array.from({ length: Math.floor(daysInMonth / 5) }, (_, i) => (i + 1) * 5), daysInMonth].filter(
    (d, i, a) => a.indexOf(d) === i && (d === 1 || d === daysInMonth || daysInMonth - d >= 3),
  )
  const limitY = y(limit)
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

      {/* The SVG is absolutely positioned so its size never feeds back into the box's size. */}
      <div ref={boxRef} className="relative min-h-[140px] flex-1">
        {W > 0 && H > 0 && (
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            className="absolute inset-0"
            role="img"
            aria-label={`Cumulative infra cost for ${MONTHS[month - 1]} ${year}: ${usd2.format(total)} against a limit of ${usd.format(limit)}`}
          >
            {/* Everything animates once the chart scrolls into view, in sequence: axes fade in, the limit
                line sweeps across, the cost line and its area are revealed left to right, the end marker
                pops in, and finally the trend line sweeps across. Reveals clip the drawing with a rect
                that scales from the left, so dashes and the area stay in step with the line. */}
            <defs>
              {[
                { id: "limit", delay: 200, duration: 900 },
                { id: "cost", delay: 450, duration: 1300 },
                { id: "trend", delay: 1300, duration: 1000 },
              ].map((c) => (
                <clipPath key={c.id} id={`${uid}-${c.id}`}>
                  <rect
                    x={PAD.l - 6}
                    y={0}
                    width={W - PAD.l + 6}
                    height={H}
                    className="transition-transform ease-out motion-reduce:transition-none"
                    style={{
                      transformBox: "fill-box",
                      transformOrigin: "left center",
                      transform: `scaleX(${ready ? 1 : 0})`,
                      transitionDuration: `${c.duration}ms`,
                      transitionDelay: `${c.delay}ms`,
                    }}
                  />
                </clipPath>
              ))}
            </defs>

            {/* horizontal grid + y labels (fade in, top to bottom) */}
            {yTicks.map((v, i) => (
              <g
                key={v}
                opacity={ready ? 1 : 0}
                className="transition-opacity duration-500 motion-reduce:transition-none"
                style={{ transitionDelay: `${(yTicks.length - 1 - i) * 70}ms` }}
              >
                <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.1} />
                <text x={PAD.l - 8} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-muted-foreground text-[10px] tabular-nums">
                  {compact(v)}
                </text>
              </g>
            ))}
            {/* x labels (day of month) */}
            {xTicks.map((d, i) => (
              <text
                key={d}
                x={x(d)}
                y={H - 6}
                textAnchor="middle"
                opacity={ready ? 1 : 0}
                className="fill-muted-foreground text-[10px] tabular-nums transition-opacity duration-500 motion-reduce:transition-none"
                style={{ transitionDelay: `${150 + i * 60}ms` }}
              >
                {d === 1 ? `${MONTHS[month - 1]} 1` : d}
              </text>
            ))}

            {/* limit: higher daily limit x 30 */}
            <g clipPath={`url(#${uid}-limit)`}>
              <line x1={PAD.l} x2={W - PAD.r} y1={limitY} y2={limitY} stroke={RED} strokeWidth={1.5} strokeDasharray="6 4" />
            </g>
            <text
              x={PAD.l + 6}
              y={limitY - 5}
              textAnchor="start"
              fill={RED}
              opacity={ready ? 1 : 0}
              className="text-[10px] font-medium tabular-nums transition-opacity duration-500 motion-reduce:transition-none"
              style={{ transitionDelay: "900ms" }}
            >
              Limit {usd.format(limit)}
            </text>

            {/* cumulative cost: area and line revealed together, then the end marker pops in */}
            {last && (
              <>
                <g clipPath={`url(#${uid}-cost)`}>
                  <path d={area} fill={SKY} fillOpacity={0.15} />
                  <path d={line} fill="none" stroke={SKY} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                </g>
                <g
                  className="transition-[transform,opacity] duration-500 ease-out motion-reduce:transition-none"
                  style={{
                    transformBox: "fill-box",
                    transformOrigin: "center",
                    transform: `scale(${ready ? 1 : 0})`,
                    opacity: ready ? 1 : 0,
                    transitionDelay: "1650ms",
                  }}
                >
                  {/* soft ping ring, then the dot */}
                  <circle
                    cx={x(last.day)}
                    cy={y(last.total)}
                    r={5}
                    fill={SKY}
                    opacity={0.5}
                    className="animate-ping motion-reduce:animate-none"
                    style={{ transformBox: "fill-box", transformOrigin: "center" }}
                  />
                  <circle cx={x(last.day)} cy={y(last.total)} r={4} fill={SKY} stroke="var(--card)" strokeWidth={2} />
                </g>
              </>
            )}

            {/* trend: least-squares line through the data, carried on to the last day of the month */}
            {trend && trendEnd !== null && (
              <g clipPath={`url(#${uid}-trend)`}>
                <line x1={x(1)} y1={y(trend.at(1))} x2={x(daysInMonth)} y2={y(trendEnd)} stroke={AMBER} strokeWidth={1.75} strokeLinecap="round" />
              </g>
            )}

            {/* per-day hover targets with native tooltips */}
            {points.map((p) => (
              <rect key={p.date} x={r(x(p.day) - plotW / daysInMonth / 2)} y={PAD.t} width={r(plotW / daysInMonth)} height={plotH} fill="transparent">
                <title>{`${MONTHS[month - 1]} ${p.day}: ${usd2.format(p.total)} total (${usd2.format(p.daily)} that day)`}</title>
              </rect>
            ))}
          </svg>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded" style={{ background: SKY }} />
          Cumulative infra cost
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded" style={{ background: AMBER }} />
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
