"use client"

import { ServiceCost } from "@/lib/types"
import { Card, CardContent } from "@/components/ui/card"
import { CostSparkline } from "@/components/CostSparkline"
import { Skeleton } from "@/components/ui/skeleton"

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
        {[...Array(10)].map((_, i) => (
          <Skeleton key={i} className="h-44 w-full" />
        ))}
      </div>
    )
  }

  if (services.length === 0) {
    return <p className="text-sm text-muted-foreground">No service costs found for this day.</p>
  }

  return (
    <div className={grid}>
      {services.map((s, i) => {
        const color = ACCENTS[i % ACCENTS.length]
        return (
        <Card key={s.service}>
          <CardContent className="space-y-2 p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
              #{i + 1}
            </div>
            <p className="line-clamp-2 min-h-10 text-sm font-medium leading-5" title={s.service}>
              {s.service}
            </p>
            <p className="text-xl font-semibold tabular-nums">{usd.format(s.cost)}</p>
            <CostSparkline data={s.history} color={color} delay={i * 60} />
          </CardContent>
        </Card>
        )
      })}
    </div>
  )
}
