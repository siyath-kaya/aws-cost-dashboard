"use client"

import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/DatePicker"
import { BedrockUsageTable } from "@/components/BedrockUsageTable"
import { useDashboard } from "@/components/DashboardProvider"

export default function BedrockUsagePage() {
  const { bedrock, setBedrockRange, loadBedrock } = useDashboard()
  const { from: rangeFrom, to: rangeTo, usage, isLoading: usageLoading, error: usageError } = bedrock
  const loadUsage = loadBedrock

  return (
    <div className="p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Bedrock Usage</h1>
          <p className="text-muted-foreground mt-1">
            Amazon Bedrock calls, tokens and cost per user for a date range
          </p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <CardTitle>Bedrock Usage by User</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <DatePicker
                  value={rangeFrom}
                  onChange={(d) => d && setBedrockRange({ from: d })}
                  placeholder="From"
                  className="w-[200px]"
                />
                <span className="text-muted-foreground">to</span>
                <DatePicker
                  value={rangeTo}
                  onChange={(d) => d && setBedrockRange({ to: d })}
                  placeholder="To"
                  className="w-[200px]"
                />
                <Button onClick={loadUsage} disabled={usageLoading} variant="outline">
                  <RefreshCw className={`mr-2 h-4 w-4 ${usageLoading ? "animate-spin" : ""}`} />
                  Fetch usage
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {usageError && (
              <div className="mb-4 rounded-md bg-destructive/10 border border-destructive/20 p-4 text-destructive">
                {usageError}
              </div>
            )}
            <BedrockUsageTable data={usage} isLoading={usageLoading} />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
