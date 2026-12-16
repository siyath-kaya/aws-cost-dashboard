"use client"

import { useEffect, useRef, useState } from "react"
import { format, parseISO } from "date-fns"
import { DailyCost, ServiceCost, TOP_SERVICES_COUNT } from "@/lib/types"
import { Card, CardContent } from "@/components/ui/card"
import { CostSparkline } from "@/components/CostSparkline"
import { Skeleton } from "@/components/ui/skeleton"
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "@/components/ui/carousel"

interface TopServicesCardsProps {
  services: ServiceCost[]
  isLoading?: boolean
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

// Accent per rank: Tailwind -600 palette colors as hex, so the SVG line never depends on generated CSS.
const ACCENTS = ["#0284c7", "#9333ea", "#0d9488", "#65a30d", "#e11d48"] // sky, purple, teal, lime, rose

const grid = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"

export function TopServicesCards({ services, isLoading }: TopServicesCardsProps) {
  if (isLoading) {
    return (
      <div className={grid}>
        {[...Array(TOP_SERVICES_COUNT)].map((_, i) => (
          <Skeleton key={i} className="h-44 w-full" />
        ))}
      </div>
    )
  }

  if (services.length === 0) {
    return <p className="text-sm text-muted-foreground">No service costs found for this day.</p>
  }

  return (
    <>
      {/* phones: a swipeable carousel, one card per slide; sm and up: the grid */}
      <ServiceCarousel services={services} />
      <ServiceGrid services={services} />
    </>
  )
}

// Mobile view: one card per slide (swipe or use the arrows). Tapping a card expands it in place, since there are
// no neighbours to float over.
function ServiceCarousel({ services }: { services: ServiceCost[] }) {
  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(0)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    if (!api) return
    const onSelect = () => {
      setCurrent(api.selectedScrollSnap())
      setOpen(null)
    }
    api.on("select", onSelect)
    return () => {
      api.off("select", onSelect)
    }
  }, [api])

  return (
    <div className="sm:hidden">
      <Carousel setApi={setApi} opts={{ align: "start" }} aria-label="Top AWS services">
        <CarouselContent>
          {services.map((s, i) => {
            const isOpen = open === i
            const toggle = () => setOpen(isOpen ? null : i)
            return (
              <CarouselItem key={s.service}>
                <ServiceCard
                  s={s}
                  rank={i + 1}
                  color={ACCENTS[i % ACCENTS.length]}
                  delay={0}
                  expanded={isOpen}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={toggle}
                  onKeyDown={(e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      toggle()
                    }
                  }}
                />
              </CarouselItem>
            )
          })}
        </CarouselContent>
        <div className="mt-3 flex items-center justify-between">
          <CarouselPrevious className="static translate-y-0" />
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {current + 1} / {services.length}
          </span>
          <CarouselNext className="static translate-y-0" />
        </div>
      </Carousel>
    </div>
  )
}

// Anchors the enlarged card to the side of its grid cell that has room, per breakpoint
// (1 column: full width; 2 columns: odd cards grow leftwards; 5 columns: the last two grow leftwards).
function anchorClasses(i: number) {
  const sm = i % 2 === 1 ? "sm:left-auto sm:right-0" : "sm:left-0 sm:right-auto"
  const lg = i % 5 >= 3 ? "lg:left-auto lg:right-0" : "lg:left-0 lg:right-auto"
  return `absolute top-0 left-0 z-20 shadow-xl dark:ring-white/40 dark:shadow-[0_0_3px_1px_rgba(255,255,255,0.45),0_20px_25px_-5px_rgba(0,0,0,0.5)] ${sm} ${lg}`
}
const GROWN_WIDTH = "w-full sm:w-[calc(200%+1rem)] lg:w-[calc(250%+1.5rem)]"

// Starts at the size of the card it covers, then grows (width + graph height) on the next frame.
function GrowingCard({ i, ...props }: { i: number } & React.ComponentProps<typeof ServiceCard>) {
  const [grown, setGrown] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <ServiceCard
      {...props}
      expanded={grown}
      className={`cursor-pointer dark:bg-muted transition-[width] duration-300 ease-out motion-reduce:transition-none ${
        grown ? GROWN_WIDTH : "w-full"
      } ${anchorClasses(i)}`}
    />
  )
}

function ServiceGrid({ services }: { services: ServiceCost[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  // Close on Escape or a click outside the grid.
  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null)
    const onDown = (e: PointerEvent) => {
      if (!gridRef.current?.contains(e.target as Node)) setOpen(null)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("pointerdown", onDown)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("pointerdown", onDown)
    }
  }, [open])

  return (
    <div ref={gridRef} className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-5">
      {services.map((s, i) => {
        const color = ACCENTS[i % ACCENTS.length]
        const isOpen = open === i
        const toggle = () => setOpen(isOpen ? null : i)
        const interactive = {
          role: "button" as const,
          tabIndex: 0,
          "aria-expanded": isOpen,
          onClick: toggle,
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              toggle()
            }
          },
        }
        return (
          // The cell keeps its size in the grid; the enlarged copy floats over its neighbours.
          <div key={s.service} className="relative">
            <ServiceCard
              s={s}
              rank={i + 1}
              color={color}
              delay={i * 60}
              className={`cursor-pointer transition-colors hover:bg-accent/40 ${isOpen ? "invisible" : ""}`}
              {...interactive}
            />
            {isOpen && (
              <GrowingCard i={i} s={s} rank={i + 1} color={color} {...interactive} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function ServiceCard({
  s, rank, color, delay = 0, expanded = false, className, ...rest
}: {
  s: ServiceCost
  rank: number
  color: string
  delay?: number
  expanded?: boolean
  className?: string
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Card className={className} {...rest}>
      <CardContent className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
          #{rank}
        </div>
        <p
          className={`text-sm font-medium leading-5 ${expanded ? "" : "line-clamp-2 min-h-10"}`}
          title={s.service}
        >
          {s.service}
        </p>
        <p className="text-xl font-semibold tabular-nums">{usd.format(s.cost)}</p>
        <CostSparkline data={s.history} color={color} delay={delay} heightClass={expanded ? "h-40" : "h-14"} gridLines={expanded} averageLine={expanded} />
        {expanded && <CostStats history={s.history} />}
      </CardContent>
    </Card>
  )
}

// Highest, lowest and average daily cost over the days the graph shows.
function CostStats({ history }: { history: DailyCost[] }) {
  if (history.length === 0) return null
  const highest = history.reduce((a, b) => (b.cost > a.cost ? b : a))
  const lowest = history.reduce((a, b) => (b.cost < a.cost ? b : a))
  const average = history.reduce((sum, d) => sum + d.cost, 0) / history.length
  const day = (d: DailyCost) => format(parseISO(d.date), "MMM d")

  const stats = [
    { label: "Highest", value: highest.cost, note: day(highest) },
    { label: "Lowest", value: lowest.cost, note: day(lowest) },
    { label: "Average", value: average, note: `${history.length} days` },
  ]
  return (
    <dl className="grid grid-cols-3 gap-2 border-t pt-3">
      {stats.map((x) => (
        <div key={x.label}>
          <dt className="text-xs text-muted-foreground">{x.label}</dt>
          <dd className="text-sm font-semibold tabular-nums">{usd.format(x.value)}</dd>
          <dd className="text-[11px] text-muted-foreground">{x.note}</dd>
        </div>
      ))}
    </dl>
  )
}
