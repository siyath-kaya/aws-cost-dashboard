"use client"

import { useEffect } from "react"
import { format } from "date-fns"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { RadialGauge } from "@/components/RadialGauge"
import { PodStatusCard } from "@/components/PodStatusCard"
import { useDashboard } from "@/components/DashboardProvider"
import { useGaugeSettings } from "@/lib/gaugeSettings"

export default function DashboardPage() {
  const { infra, loadInfra } = useDashboard()
  const { date, data, isLoading, error } = infra
  const gauges = useGaugeSettings()

  // Same cached data as the Infra Costs page: fetched on first visit, reused afterwards.
  useEffect(() => {
    loadInfra()
  }, [loadInfra])

  const dayCost = (platform: string) => data.find((r) => r.platform === platform)?.billingDayCost ?? 0

  return (
    <div className="p-6">
      <div className="max-w-screen-2xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground mt-1">Daily cost for {format(date, "PPP")}</p>
        </div>

        {error && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 p-4 text-destructive">{error}</div>
        )}

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="space-y-6 px-5 py-4">
              {[
                { label: "Infra cost", platform: "AWS Infra", limits: gauges.infra },
                { label: "Bedrock cost", platform: "AWS Bedrock", limits: gauges.bedrock },
              ].map((g, i) => (
                <div key={g.platform} className={i > 0 ? "border-t pt-6" : undefined}>
                  {isLoading ? (
                    <div className="space-y-3">
                      <Skeleton className="mx-auto h-7 w-32" />
                      <Skeleton className="mx-auto h-[168px] w-[255px] max-w-full" />
                    </div>
                  ) : (
                    <RadialGauge label={g.label} value={dayCost(g.platform)} limits={g.limits} />
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <PodStatusCard />
        </div>
      </div>
    </div>
  )
}
