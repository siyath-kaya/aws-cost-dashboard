"use client"

import { useId } from "react"
import { format, parseISO } from "date-fns"
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts"
import { DailyCost } from "@/lib/types"
import { useInView } from "@/lib/useInView"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

interface CostSparklineProps {
  data: DailyCost[]
  color: string // hex color for the line and gradient fill
  delay?: number // ms, to stagger the draw-in across cards
  heightClass?: string // Tailwind height of the plot area
  gridLines?: boolean // horizontal lines + cost labels (for the enlarged card)
  averageLine?: boolean // dashed line at the average daily cost, with a label (for the enlarged card)
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

// Gradient-filled area chart of daily cost (shadcn chart on Recharts). The y-axis fits the series' own
// min/max so the *change* is visible; the tooltip gives the exact date and cost. The chart is mounted
// once it scrolls into view, so Recharts' draw-in animation plays when the user can see it.
export function CostSparkline({ data, color, delay = 0, heightClass = "h-14", gridLines = false, averageLine = false }: CostSparklineProps) {
  const [ref, ready] = useInView<HTMLDivElement>()
  const gradientId = useId().replace(/:/g, "")
  if (!data || data.length < 2) return null

  const costs = data.map((d) => d.cost)
  const min = Math.min(...costs)
  const max = Math.max(...costs)
  const average = costs.reduce((s, c) => s + c, 0) / costs.length
  const first = data[0]
  const last = data[data.length - 1]
  const config = { cost: { label: "Cost", color } } satisfies ChartConfig

  return (
    <div ref={ref}>
      <div className={`transition-[height] duration-300 ease-out motion-reduce:transition-none ${heightClass}`}>
        {ready && (
          <ChartContainer
            config={config}
            className="aspect-auto h-full w-full"
            role="img"
            aria-label={`Daily cost from ${first.date} to ${last.date}: ${usd.format(first.cost)} to ${usd.format(last.cost)}, low ${usd.format(min)}, high ${usd.format(max)}`}
          >
            <AreaChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 4 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-cost)" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="var(--color-cost)" stopOpacity={0.1} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} horizontal={gridLines} strokeDasharray="3 3" />
              <XAxis dataKey="date" hide />
              <YAxis
                hide={!gridLines}
                domain={[min === max ? min - 1 : min, max === min ? max + 1 : max]}
                width={52}
                tickLine={false}
                axisLine={false}
                tickCount={5}
                tickFormatter={(v: number) => usd.format(v)}
              />
              <ChartTooltip
                cursor={{ strokeDasharray: "2 2" }}
                content={
                  <ChartTooltipContent
                    hideIndicator
                    labelFormatter={(label) => format(parseISO(String(label)), "MMM d")}
                    formatter={(value) => usd.format(Number(value))}
                  />
                }
              />
              <Area
                dataKey="cost"
                type="linear"
                fill={`url(#${gradientId})`}
                fillOpacity={0.4}
                stroke="var(--color-cost)"
                strokeWidth={2}
                animationBegin={delay}
                animationDuration={1000}
              />
              {averageLine && (
                <ReferenceLine
                  y={average}
                  stroke="var(--foreground)"
                  strokeOpacity={0.7}
                  strokeDasharray="6 4"
                  label={{ value: `Avg ${usd.format(average)}`, position: "insideTopRight", fontSize: 10, fill: "var(--foreground)" }}
                />
              )}
            </AreaChart>
          </ChartContainer>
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
