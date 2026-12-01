"use client"

import { PlatformBilling } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"

interface BillingTableProps {
  data: PlatformBilling[]
  isLoading?: boolean
  selectedDate: string
  lastUpdated: string
}

const columns = [
  { key: "platform", label: "Platform" },
  { key: "previousDayCost", label: "Prev Day" },
  { key: "billingDayCost", label: "Sel. Day" },
  { key: "avgDailyCost7Days", label: "7d Avg" },
  { key: "currentMonthCost", label: "Month" },
] as const

const PLATFORM_DOT: Record<string, string> = {
  "AWS Infra": "bg-sky-600",
  "AWS Bedrock": "bg-purple-600",
  Azure: "bg-teal-600",
  GCP: "bg-lime-600",
}

function formatCurrency(value: number, currency: string = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function getDeltaBadge(current: number, previous: number) {
  if (previous === 0) return null
  const delta = ((current - previous) / previous) * 100
  const isPositive = delta >= 0
  return (
    <Badge variant={isPositive ? "destructive" : "success"} className="ml-2 text-xs">
      {isPositive ? "+" : ""}{delta.toFixed(1)}%
    </Badge>
  )
}

export function BillingTable({ data, isLoading, selectedDate, lastUpdated }: BillingTableProps) {
  const totalPreviousDay = data.reduce((sum, row) => sum + row.previousDayCost, 0)
  const totalSelectedDay = data.reduce((sum, row) => sum + row.billingDayCost, 0)
  const totalAvgDaily = data.reduce((sum, row) => sum + row.avgDailyCost7Days, 0)
  const totalCurrentMonth = data.reduce((sum, row) => sum + row.currentMonthCost, 0)

  if (isLoading) {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((col) => (
              <TableHead key={col.key}><Skeleton className="h-4 w-24" /></TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...Array(5)].map((_, i) => (
            <TableRow key={i}>
              {columns.map((col) => (
                <TableCell key={col.key}><Skeleton className="h-4 w-20" /></TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            {columns.map((col) => (
              <TableCell key={col.key}><Skeleton className="h-4 w-20" /></TableCell>
            ))}
          </TableRow>
        </TableFooter>
      </Table>
    )
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((col) => (
              <TableHead key={col.key}>{col.label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((row) => (
            <TableRow key={row.platform}>
              <TableCell className="font-medium">
                <span className="inline-flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${PLATFORM_DOT[row.platform] ?? "bg-muted-foreground"}`} />
                  {row.platform}
                </span>
              </TableCell>
              <TableCell>{formatCurrency(row.previousDayCost, row.currency)}</TableCell>
              <TableCell>
                {formatCurrency(row.billingDayCost, row.currency)}
                {getDeltaBadge(row.billingDayCost, row.previousDayCost)}
              </TableCell>
              <TableCell>{formatCurrency(row.avgDailyCost7Days, row.currency)}</TableCell>
              <TableCell>{formatCurrency(row.currentMonthCost, row.currency)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow className="font-semibold bg-muted/50">
            <TableCell>Total</TableCell>
            <TableCell>{formatCurrency(totalPreviousDay)}</TableCell>
            <TableCell>
              {formatCurrency(totalSelectedDay)}
              {getDeltaBadge(totalSelectedDay, totalPreviousDay)}
            </TableCell>
            <TableCell>{formatCurrency(totalAvgDaily)}</TableCell>
            <TableCell>{formatCurrency(totalCurrentMonth)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
      <div className="flex items-center justify-between mt-4 text-sm text-muted-foreground">
        <span>Last refreshed: {new Date(lastUpdated).toLocaleTimeString()}</span>
        <span>All costs in USD</span>
      </div>
    </div>
  )
}