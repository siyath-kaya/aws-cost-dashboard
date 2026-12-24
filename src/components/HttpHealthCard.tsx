"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Globe, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tip } from "@/components/Tip"
import { STATES, StatusDot } from "@/components/PodStatusCard"
import { HttpMonitor, HttpResult, hostOf } from "@/lib/httpHealth"
import { useHttpMonitors } from "@/lib/httpMonitors"
import { cn } from "@/lib/utils"

const REFRESH_MS = 60_000

function HttpTile({ monitor, result }: { monitor: HttpMonitor; result?: HttpResult }) {
  const state = result ? STATES[result.state] : null
  const shown = result?.statusLine || result?.message
  return (
    <div className={cn("space-y-2 rounded-lg border bg-card p-3 transition-colors", state?.border)}>
      <div className="flex items-center gap-3">
        <Globe className="h-7 w-7 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <Tip content={monitor.name || hostOf(monitor.url)}>
            <p className="truncate text-[21px] font-medium leading-tight">{monitor.name || hostOf(monitor.url)}</p>
          </Tip>
          <Tip content={monitor.url}>
            <p className="truncate font-mono text-[11px] text-muted-foreground">{monitor.url}</p>
          </Tip>
        </div>
        {result ? <StatusDot state={result.state} /> : <Skeleton className="h-3 w-3 rounded-full" />}
      </div>

      {!result ? (
        <Skeleton className="h-5 w-full" />
      ) : (
        <div className="space-y-0.5 text-sm">
          {/* the final status line, as `curl -sIL <link>` prints it */}
          <p className={cn("font-mono text-xs", result.state === "up" ? "font-medium text-success" : result.state === "degraded" ? "font-medium text-warning" : "text-muted-foreground")}>
            {shown}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            expects {monitor.expectedStatus}
            {result.ms !== undefined && ` · ${result.ms} ms`}
          </p>
        </div>
      )}
    </div>
  )
}

// HTTP health checks for every link added on the Settings page: `curl -sIL <link>`, final status line compared with the
// status the monitor expects. Checked as a queue (one request at a time, each tile updates as its answer arrives),
// every minute while the tab is visible.
export function HttpHealthCard({ className }: { className?: string }) {
  const monitors = useHttpMonitors()
  const [results, setResults] = useState<Record<string, HttpResult>>({})
  const [refreshing, setRefreshing] = useState(false)
  const [tick, setTick] = useState(0)
  const freshRef = useRef(false) // the next run skips the server's short-lived cache (set by the refresh button)
  const lastRunRef = useRef(0)

  useEffect(() => {
    if (monitors.length === 0) return
    let cancelled = false
    const fresh = freshRef.current
    freshRef.current = false
    lastRunRef.current = Date.now()
    const checkOne = async (monitor: HttpMonitor): Promise<HttpResult> => {
      try {
        const res = await fetch("/api/health/http", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ monitors: [monitor], fresh }) })
        if (!res.ok) throw new Error("request failed")
        const body: { data: HttpResult[] } = await res.json()
        const result = body.data.find((r) => r.id === monitor.id)
        if (!result) throw new Error("no result")
        return result
      } catch {
        return { id: monitor.id, state: "error", message: "Could not run the check.", checkedAt: new Date().toISOString() }
      }
    }
    const runQueue = async () => {
      for (const monitor of monitors) {
        const result = await checkOne(monitor)
        if (cancelled) return
        setResults((prev) => ({ ...prev, [result.id]: result }))
      }
      setRefreshing(false)
    }
    runQueue()
    return () => {
      cancelled = true
    }
  }, [monitors, tick])

  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setTick((k) => k + 1)
    }, REFRESH_MS)
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastRunRef.current >= REFRESH_MS) setTick((k) => k + 1)
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  const refresh = () => {
    freshRef.current = true
    setRefreshing(true)
    setTick((k) => k + 1)
  }

  const checkedAt = Object.values(results).map((r) => r.checkedAt).sort().at(-1)

  return (
    <section className={cn("space-y-4", className)}>
      <div className="flex flex-row items-start justify-between gap-2">
        <div>
          <h2 className="text-base leading-snug font-medium">HTTP health</h2>
          {checkedAt && monitors.length > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">Checked {new Date(checkedAt).toLocaleTimeString()} · refreshes every minute</p>
          )}
        </div>
        {monitors.length > 0 && (
          <Button variant="ghost" size="icon-sm" onClick={refresh} disabled={refreshing} aria-label="Check links now">
            <RefreshCw className={refreshing ? "animate-spin" : ""} />
          </Button>
        )}
      </div>
      {monitors.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No links are being checked. Add a web link in{" "}
          <Link href="/settings" className="underline underline-offset-2">Settings</Link>.
        </p>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {monitors.map((m) => (
            <HttpTile key={m.id} monitor={m} result={results[m.id]} />
          ))}
        </div>
      )}
    </section>
  )
}
