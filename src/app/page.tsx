"use client"

import { useEffect } from "react"
import { format } from "date-fns"
import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/DatePicker"
import { LinearGauge } from "@/components/LinearGauge"
import { useGaugeSettings } from "@/lib/gaugeSettings"
import { Skeleton } from "@/components/ui/skeleton"
import { TopServicesCards } from "@/components/TopServicesCards"
import { BillingTable } from "@/components/BillingTable"
import { useDashboard } from "@/components/DashboardProvider"

export default function Dashboard() {
  const { infra, setInfraDate, loadInfra } = useDashboard()
  const { date: selectedDate, data, topServices, isLoading, lastUpdated, error } = infra

  // Fetches on first visit only; coming back to this page reuses the cached data.
  useEffect(() => {
    loadInfra()
  }, [loadInfra])

  const gauges = useGaugeSettings()
  const dayCost = (platform: string) => data.find((r) => r.platform === platform)?.billingDayCost ?? 0

  const handleRefresh = () => loadInfra(true)

  const handleDateChange = (date: Date | undefined) => {
    if (date) setInfraDate(date)
  }

  return (
    <div className="p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Infra Costs</h1>
            <p className="text-muted-foreground mt-1">
              Daily cost monitoring across AWS, Azure, and GCP
            </p>
          </div>
          <div className="flex items-center gap-4">
            <DatePicker
              value={selectedDate}
              onChange={handleDateChange}
              placeholder="Select billing date"
            />
            <Button onClick={handleRefresh} disabled={isLoading} variant="outline">
              <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        {error && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 p-4 text-destructive">
            {error}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Billing Summary for {format(selectedDate, "PPP")}</CardTitle>
          </CardHeader>
          <CardContent>
            <BillingTable
              data={data}
              isLoading={isLoading}
              selectedDate={format(selectedDate, "yyyy-MM-dd")}
              lastUpdated={lastUpdated}
            />
            <div className="mt-6 space-y-6 border-t pt-6">
              {isLoading ? (
                <>
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </>
              ) : (
                <>
                  <LinearGauge label="Infra cost" value={dayCost("AWS Infra")} limits={gauges.infra} />
                  <LinearGauge label="Bedrock cost" value={dayCost("AWS Bedrock")} limits={gauges.bedrock} />
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top 10 AWS Services on {format(selectedDate, "PPP")}</CardTitle>
          </CardHeader>
          <CardContent>
            <TopServicesCards services={topServices} isLoading={isLoading} />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
