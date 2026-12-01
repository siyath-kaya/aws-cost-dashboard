"use client"

import { BedrockUsage } from "@/lib/types"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"

interface BedrockUsageTableProps {
  data: BedrockUsage | null
  isLoading?: boolean
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const num = new Intl.NumberFormat("en-US")

const ACCESS_DOT: Record<string, string> = {
  "IAM User": "bg-sky-600",
  "Bedrock API Key": "bg-purple-600",
  "Assumed Role / SSO": "bg-rose-600",
}

const columns = ["User", "Access", "Calls", "Input", "Output", "Cache Write", "Cache Read", "Cost"]

export function BedrockUsageTable({ data, isLoading }: BedrockUsageTableProps) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        {[...Array(6)].map((_, i) => (
          <Skeleton key={i} className="h-6 w-full" />
        ))}
      </div>
    )
  }

  if (!data) {
    return <p className="text-sm text-muted-foreground">Pick a date range and click “Fetch usage”.</p>
  }

  const { totals, by_user } = data.summary

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>
          {data.start_date} → {data.end_date} ({data.num_days} day{data.num_days === 1 ? "" : "s"})
        </span>
        <Badge variant={data.cost_mode === "ce_calibrated" ? "success" : "warning"}>
          {data.cost_mode === "ce_calibrated"
            ? "Calibrated to Cost Explorer"
            : data.cost_mode === "mixed"
              ? "Partly estimated"
              : "Estimated (list price)"}
        </Badge>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((c, i) => (
                <TableHead key={c} className={i >= 2 ? "text-right" : undefined}>{c}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {by_user.map((u) => (
              <TableRow key={`${u.user}-${u.access}`}>
                <TableCell className="font-medium">{u.user}</TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${ACCESS_DOT[u.access] ?? "bg-teal-600"}`} />
                    {u.access}
                  </span>
                </TableCell>
                <TableCell className="text-right">{num.format(u.calls)}</TableCell>
                <TableCell className="text-right">{num.format(u.input_tokens)}</TableCell>
                <TableCell className="text-right">{num.format(u.output_tokens)}</TableCell>
                <TableCell className="text-right">{num.format(u.cache_write_tokens)}</TableCell>
                <TableCell className="text-right">{num.format(u.cache_read_tokens)}</TableCell>
                <TableCell className="text-right">{usd.format(u.cost)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="font-semibold bg-muted/50">
              <TableCell>Total</TableCell>
              <TableCell />
              <TableCell className="text-right">{num.format(totals.calls)}</TableCell>
              <TableCell className="text-right">{num.format(totals.input_tokens)}</TableCell>
              <TableCell className="text-right">{num.format(totals.output_tokens)}</TableCell>
              <TableCell className="text-right">{num.format(totals.cache_write_tokens)}</TableCell>
              <TableCell className="text-right">{num.format(totals.cache_read_tokens)}</TableCell>
              <TableCell className="text-right">{usd.format(totals.cost)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>

      {data.days.length > 1 && (
        <div className="overflow-x-auto">
          <h3 className="mb-2 text-sm font-medium">Daily totals</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Calls</TableHead>
                <TableHead className="text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.days.map((d) => (
                <TableRow key={d.date}>
                  <TableCell className="font-medium">{d.date}</TableCell>
                  <TableCell className="text-right">{num.format(d.totals.calls)}</TableCell>
                  <TableCell className="text-right">{usd.format(d.totals.cost)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
