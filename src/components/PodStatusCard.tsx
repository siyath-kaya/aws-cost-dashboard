"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronDown, RefreshCw, Server } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { MonitorResult, MonitorState, PodInfo, PodMonitor, formatUptime } from "@/lib/k8s"
import { usePodMonitors } from "@/lib/podMonitors"
import { cn } from "@/lib/utils"

const REFRESH_MS = 60_000

// The state is shown as a pinging dot; the text label is kept for screen readers and the hover title.
const STATES: Record<MonitorState, { label: string; dot: string; border: string }> = {
  up: { label: "Up", dot: "bg-emerald-500", border: "border-success/40" },
  degraded: { label: "Degraded", dot: "bg-warning", border: "border-warning/40" },
  down: { label: "Down", dot: "bg-red-500", border: "border-red-600/40" },
  error: { label: "Unavailable", dot: "bg-warning", border: "border-warning/40" },
}

function StatusDot({ state }: { state: MonitorState }) {
  const { label, dot } = STATES[state]
  return (
    <span className="relative flex h-3 w-3 shrink-0" role="img" aria-label={label} title={label}>
      <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:animate-none", dot)} />
      <span className={cn("relative inline-flex h-3 w-3 rounded-full", dot)} />
    </span>
  )
}

// "3 pods running", or "2 of 3 pods running" when some are not.
function runningSummary(pods: PodInfo[]) {
  const running = pods.filter((p) => p.status === "Running").length
  const noun = pods.length === 1 ? "pod" : "pods"
  return running === pods.length ? `${running} ${noun} running` : `${running} of ${pods.length} ${noun} running`
}

function MonitorTile({ monitor, result }: { monitor: PodMonitor; result?: MonitorResult }) {
  const state = result ? STATES[result.state] : null
  const [open, setOpen] = useState(false)
  const expandable = !!result && result.pods.length > 0
  const toggle = () => setOpen((o) => !o)

  return (
    <div
      className={cn(
        "relative space-y-2 rounded-lg border bg-card p-3 transition-colors",
        state?.border,
        expandable && "cursor-pointer hover:bg-muted",
        open && "z-20 rounded-b-none border-b-0",
      )}
      {...(expandable
        ? {
            role: "button",
            tabIndex: 0,
            "aria-expanded": open,
            onClick: toggle,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                toggle()
              }
            },
          }
        : {})}
    >
      <div className="flex items-center gap-3">
        <Server className="h-7 w-7 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[21px] font-medium leading-tight" title={monitor.name || monitor.label}>{monitor.name || monitor.label}</p>
          <p className="truncate font-mono text-[11px] text-muted-foreground" title={`${monitor.context} · ${monitor.namespace} · ${monitor.label}`}>
            {monitor.namespace} · {monitor.label}
          </p>
        </div>
        {result ? <StatusDot state={result.state} /> : <Skeleton className="h-3 w-3 rounded-full" />}
      </div>

      {!result ? (
        <Skeleton className="h-5 w-full" />
      ) : result.state === "down" ? (
        <p className="text-xs text-muted-foreground">{result.message ?? "No resources found."}</p>
      ) : result.state === "error" ? (
        <p className="text-xs text-muted-foreground">{result.message}</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className={result.state === "up" ? "font-medium text-success" : "font-medium text-warning"}>{runningSummary(result.pods)}</span>
            <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
          </div>
          {/* The pod list is a panel attached to the bottom of the tile and floats over whatever is below it,
              so opening a tile never moves or stretches any other card. The 0fr -> 1fr grid-rows trick
              animates its height. */}
          <div
            className={cn(
              "absolute inset-x-0 top-full grid rounded-b-lg bg-card transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
              open ? cn("grid-rows-[1fr] border border-t-0 shadow-lg", state?.border) : "grid-rows-[0fr] border-0",
            )}
          >
            <ul className="min-h-0 space-y-1 overflow-hidden px-3" aria-hidden={!open}>
              {result.pods.map((p, idx) => (
                <li key={p.name} className={cn("flex items-baseline justify-between gap-3 border-t pt-1 text-xs", idx === result.pods.length - 1 && "pb-3")}>
                  <span className="min-w-0 truncate font-mono text-muted-foreground" title={p.name}>{p.name}</span>
                  <span className="shrink-0 tabular-nums">
                    <span className={p.status === "Running" ? "font-medium text-success" : "font-medium text-warning"}>{p.status}</span>
                    <span className="text-muted-foreground"> · up {formatUptime(p.age)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}

// Pod status for every resource added on the Settings page, refreshed every minute.
export function PodStatusCard() {
  const monitors = usePodMonitors()
  const [results, setResults] = useState<Record<string, MonitorResult>>({})
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (monitors.length === 0) return
    let cancelled = false
    fetch("/api/k8s/pods", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ monitors }) })
      .then((res) => {
        if (!res.ok) throw new Error("request failed")
        return res.json()
      })
      .then((body: { data: MonitorResult[] }) => {
        if (cancelled) return
        setResults(Object.fromEntries(body.data.map((r) => [r.id, r])))
        setError(null)
      })
      .catch(() => !cancelled && setError("Could not check the pods."))
      .finally(() => !cancelled && setRefreshing(false))
    return () => {
      cancelled = true
    }
  }, [monitors, tick])

  useEffect(() => {
    const t = setInterval(() => setTick((k) => k + 1), REFRESH_MS)
    return () => clearInterval(t)
  }, [])

  const refresh = () => {
    setRefreshing(true)
    setTick((k) => k + 1)
  }

  const checkedAt = Object.values(results).map((r) => r.checkedAt).sort().at(-1)

  return (
    <Card className="md:col-span-1 lg:col-span-3">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>Pod status</CardTitle>
          {checkedAt && monitors.length > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">Checked {new Date(checkedAt).toLocaleTimeString()} · refreshes every minute</p>
          )}
        </div>
        {monitors.length > 0 && (
          <Button variant="ghost" size="icon-sm" onClick={refresh} disabled={refreshing} aria-label="Check pods now">
            <RefreshCw className={refreshing ? "animate-spin" : ""} />
          </Button>
        )}
      </CardHeader>
      <CardContent className="min-h-40">
        {monitors.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No pods are being monitored. Add a namespace, context and label in{" "}
            <Link href="/settings" className="underline underline-offset-2">Settings</Link>.
          </p>
        ) : (
          <>
            {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
            <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {monitors.map((m) => (
                <MonitorTile key={m.id} monitor={m} result={results[m.id]} />
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
