"use client"

import { useEffect } from "react"
import { format } from "date-fns"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { RadialGauge } from "@/components/RadialGauge"
import { HttpHealthCard } from "@/components/HttpHealthCard"
import { PodStatusCard } from "@/components/PodStatusCard"
import { MonthTrendChart, MonthTrendChartSkeleton } from "@/components/MonthTrendChart"
import { useDashboard } from "@/components/DashboardProvider"
import { dailyLimits, monthlyLimit, useGaugeSettings } from "@/lib/gaugeSettings"

export default function DashboardPage() {
  const { infra, loadInfra } = useDashboard()
  const { date, data, monthTrend, isLoading, error } = infra
  const gauges = useGaugeSettings()
  const billingDate = format(date, "yyyy-MM-dd")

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

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
          <Card className="min-w-0">
            <CardContent className="space-y-6 px-5 py-4">
              {[
                { label: "Infra cost", platform: "AWS Infra", limits: dailyLimits(gauges, "infra", billingDate) },
                { label: "Bedrock cost", platform: "AWS Bedrock", limits: dailyLimits(gauges, "bedrock", billingDate) },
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

          {/* The chart and the pod status share the height of the gauge card: the chart on top, pod status below it. */}
          <div className="flex min-w-0 flex-col gap-6 md:col-span-1 lg:col-span-3">
            <Card className="flex-1">
              <CardContent className="flex min-h-[250px] flex-1 flex-col">
                {isLoading ? (
                  <MonthTrendChartSkeleton />
                ) : monthTrend.length === 0 ? (
                  <p className="py-16 text-center text-sm text-muted-foreground">The month&apos;s daily costs could not be loaded.</p>
                ) : (
                  <MonthTrendChart days={monthTrend} selectedDate={billingDate} limit={monthlyLimit(gauges, "infra")} />
                )}
              </CardContent>
            </Card>
            <PodStatusCard className="flex-1" />
            <HttpHealthCard />
          </div>
        </div>
      </div>
    </div>
  )
}
