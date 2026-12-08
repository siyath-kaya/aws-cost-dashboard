"use client"

import { useEffect, useState } from "react"
import { RefreshCw, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ClaudeLogo } from "@/components/ClaudeLogo"
import { Finding, Insights, bySavingsDesc, totalSavings } from "@/lib/insights"

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

// Confidence is good when high; effort and risk are good when low.
const GOOD = "bg-success/15 text-success"
const MID = "bg-warning/15 text-warning"
const BAD = "bg-red-600/15 text-red-600 dark:text-red-400"
const tone = (level: string, goodWhenHigh: boolean) =>
  level === "medium" ? MID : (level === "high") === goodWhenHigh ? GOOD : BAD

function FindingBlock({ f, rank }: { f: Finding; rank: number }) {
  return (
    <article className="space-y-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {rank}. {f.title}
        </h3>
        <span className="text-sm font-semibold tabular-nums">
          {f.estMonthlySavingsUsd === null ? (
            <span className="font-normal text-muted-foreground">savings not quantified</span>
          ) : (
            `${usd.format(f.estMonthlySavingsUsd)} / month`
          )}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant="outline">{f.category.replace("_", " ")}</Badge>
        <Badge variant="secondary" className={tone(f.confidence, true)}>confidence: {f.confidence}</Badge>
        <Badge variant="secondary" className={tone(f.effort, false)}>effort: {f.effort}</Badge>
        <Badge variant="secondary" className={tone(f.risk, false)}>risk: {f.risk}</Badge>
      </div>
      <p className="text-sm">{f.summary}</p>
      <p className="text-xs text-muted-foreground">Evidence: {f.evidence}</p>
      <ol className="list-decimal space-y-0.5 pl-5 text-sm">
        {f.actionSteps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {f.affectedResources && f.affectedResources.length > 0 && (
        <p className="text-xs text-muted-foreground">Affected: {f.affectedResources.join(", ")}</p>
      )}
    </article>
  )
}

// Findings Claude recorded through the MCP server (run /cost-review in Claude Code).
export function InsightsCard() {
  const [insights, setInsights] = useState<Insights | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch("/api/insights", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("request failed")
        return res.json()
      })
      .then((body) => {
        if (cancelled) return
        setInsights(body.data)
        setFailed(false)
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const [confirming, setConfirming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearError, setClearError] = useState(false)

  const clear = async () => {
    setClearing(true)
    setClearError(false)
    try {
      const res = await fetch("/api/insights", { method: "DELETE" })
      if (!res.ok) throw new Error("request failed")
      setInsights((await res.json()).data)
      setConfirming(false)
    } catch {
      setClearError(true)
    } finally {
      setClearing(false)
    }
  }

  const load = () => {
    setLoading(true)
    setReloadKey((k) => k + 1)
  }

  const findings = insights ? [...insights.findings].sort(bySavingsDesc) : []
  const monthly = totalSavings(findings)

  return (
    <Card>
      <CardContent className="space-y-4 py-4">
        <div className="relative flex flex-col items-center gap-1 text-center">
          <h2 className="text-xl font-semibold tracking-tight">Insights</h2>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            Powered by Claude
            <ClaudeLogo className="h-5 w-5" />
          </p>
          <Button variant="ghost" size="icon-sm" className="absolute right-0 top-0" onClick={load} disabled={loading} aria-label="Reload insights">
            <RefreshCw className={loading ? "animate-spin" : ""} />
          </Button>
        </div>

        {loading && !insights ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : failed ? (
          <p className="text-center text-sm text-muted-foreground">Insights could not be loaded.</p>
        ) : findings.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            No insights yet. In Claude Code, run <code className="font-mono">/cost-review</code> with the aws-cost-dashboard MCP server connected, then reload.
          </p>
        ) : (
          <>
            {insights?.period && (
              <p className="text-center text-xs text-muted-foreground">
                Reviewed {insights.period.start} to {insights.period.end} (end exclusive)
                {insights.updatedAt && ` · updated ${new Date(insights.updatedAt).toLocaleString()}`}
              </p>
            )}
            {insights?.executiveSummary && <p className="text-sm">{insights.executiveSummary}</p>}
            <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-muted p-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Estimated savings</p>
                <p className="text-2xl font-semibold tabular-nums text-success">{usd.format(monthly)} / month</p>
              </div>
              <p className="text-sm text-muted-foreground tabular-nums">about {usd.format(monthly * 12)} / year (estimated)</p>
            </div>
            <div className="space-y-3">
              {findings.map((f, i) => (
                <FindingBlock key={f.id} f={f} rank={i + 1} />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Insights generated with AI assistance from Cost Explorer data. Verify before acting.</p>
              {confirming ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Remove all insights from this page and the report?</span>
                  <Button variant="destructive" size="sm" onClick={clear} disabled={clearing}>
                    {clearing ? "Clearing..." : "Yes, clear"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setConfirming(false)} disabled={clearing}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={() => { setClearError(false); setConfirming(true) }}>
                  <Trash2 data-icon="inline-start" />
                  Clear insights
                </Button>
              )}
            </div>
            {clearError && <p className="text-xs text-destructive">Could not clear the insights. Try again.</p>}
          </>
        )}
      </CardContent>
    </Card>
  )
}
