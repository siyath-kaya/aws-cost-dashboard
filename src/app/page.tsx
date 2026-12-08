"use client"

import { useEffect, useState } from "react"
import { format } from "date-fns"
import { FileText, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/DatePicker"
import { LinearGauge } from "@/components/LinearGauge"
import { useGaugeSettings } from "@/lib/gaugeSettings"
import { Skeleton } from "@/components/ui/skeleton"
import { TopServicesCards } from "@/components/TopServicesCards"
import { ClaudeLogo } from "@/components/ClaudeLogo"
import { MonthlyComparisonChart } from "@/components/MonthlyComparisonChart"
import { BillingTable } from "@/components/BillingTable"
import { useDashboard } from "@/components/DashboardProvider"
import { MONTHLY_HISTORY_MONTHS, TOP_SERVICES_COUNT } from "@/lib/types"
import { createReportPdf } from "@/lib/report"
import type { Insights } from "@/lib/insights"
import type { BedrockUsage } from "@/lib/types"

export default function Dashboard() {
  const { infra, bedrock, setInfraDate, loadInfra } = useDashboard()
  const { date: selectedDate, data, topServices, monthly, isLoading, lastUpdated, error } = infra

  // Fetches on first visit only; coming back to this page reuses the cached data.
  useEffect(() => {
    loadInfra()
  }, [loadInfra])

  const gauges = useGaugeSettings()
  const dayCost = (platform: string) => data.find((r) => r.platform === platform)?.billingDayCost ?? 0

  const [reporting, setReporting] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)

  // Builds the PDF from what is on screen. Bedrock usage comes from the /bedrock page's cached
  // result when there is one; otherwise it is fetched for the billing day.
  const handleReport = async () => {
    setReporting(true)
    setReportError(null)
    const dateStr = format(selectedDate, "yyyy-MM-dd")
    let usage: BedrockUsage | null = bedrock.usage
    let bedrockError: string | undefined
    if (!usage) {
      try {
        const res = await fetch(`/api/billing/bedrock-usage?from=${dateStr}&to=${dateStr}`)
        const body = await res.json()
        if (!res.ok) throw new Error(body.error || "request failed")
        usage = body.data
      } catch (err) {
        bedrockError = `Bedrock usage could not be loaded (${err instanceof Error ? err.message : "unknown error"}).`
      }
    }
    // Findings Claude recorded through the MCP server. Optional: no file, or a failed request, just means no insights section.
    let insights: Insights | null = null
    try {
      const res = await fetch("/api/insights")
      if (res.ok) insights = (await res.json()).data
    } catch {}
    try {
      await createReportPdf({ date: dateStr, billing: data, topServices, monthly, insights, gauges, bedrockUsage: usage, bedrockError })
    } catch (err) {
      console.error(err)
      setReportError("Failed to create the report")
    } finally {
      setReporting(false)
    }
  }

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
              Daily cost monitoring for AWS
            </p>
          </div>
          <div className="flex items-center gap-4">
            <DatePicker
              value={selectedDate}
              onChange={handleDateChange}
              placeholder="Select billing date"
            />
            <Button onClick={handleRefresh} disabled={isLoading} variant="outline">
              <RefreshCw data-icon="inline-start" className={isLoading ? "animate-spin" : ""} />
              Refresh
            </Button>
            <Button onClick={handleReport} disabled={isLoading || reporting || data.length === 0}>
              <FileText data-icon="inline-start" />
              {reporting ? "Preparing…" : "Create a report"}
            </Button>
          </div>
        </div>

        {(error || reportError) && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 p-4 text-destructive">
            {error ?? reportError}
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
            <CardTitle>Top {TOP_SERVICES_COUNT} AWS Services on {format(selectedDate, "PPP")}</CardTitle>
          </CardHeader>
          <CardContent>
            <TopServicesCards services={topServices} isLoading={isLoading} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Monthly cost vs. {MONTHLY_HISTORY_MONTHS}-month average</CardTitle>
          </CardHeader>
          <CardContent>
            <MonthlyComparisonChart
              monthly={monthly}
              services={topServices}
              selectedDate={format(selectedDate, "yyyy-MM-dd")}
              isLoading={isLoading}
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col items-center gap-1 py-4 text-center">
            <h2 className="text-xl font-semibold tracking-tight">Insights</h2>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              Powered by Claude
              <ClaudeLogo className="h-5 w-5" />
            </p>
            <p className="flex items-center my-1 gap-5 text-xs text-muted-foreground">
              Add your Claude API key to get insights on your infra costs.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
