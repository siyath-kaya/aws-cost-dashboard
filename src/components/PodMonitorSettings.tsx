"use client"

import { useEffect, useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { HttpMonitorSettings } from "@/components/HttpMonitorSettings"
import { MAX_MONITORS, validateMonitorInput } from "@/lib/k8s"
import { addPodMonitor, removePodMonitor, usePodMonitors } from "@/lib/podMonitors"

const EMPTY = { name: "", context: "", namespace: "", label: "" }

type Kind = "pods" | "http"
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "pods", label: "Kubernetes pods" },
  { kind: "http", label: "HTTP health check" },
]

// One monitor is added at a time; together they are what the Dashboard's pod status card (or, with the toggle
// on HTTP health check, its HTTP health section) checks. Changes here apply immediately (they are not part of
// the Save button above).
export function PodMonitorSettings() {
  const [kind, setKind] = useState<Kind>("pods")
  const monitors = usePodMonitors()
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [contexts, setContexts] = useState<string[]>([])
  const [contextsNote, setContextsNote] = useState<string | null>(null)

  // Suggestions come from the kubeconfig on the machine running the dashboard.
  useEffect(() => {
    let cancelled = false
    fetch("/api/k8s/contexts")
      .then((r) => r.json())
      .then((body: { contexts?: string[]; error?: string }) => {
        if (cancelled) return
        setContexts(body.contexts ?? [])
        setContextsNote(body.error ?? null)
      })
      .catch(() => !cancelled && setContextsNote("Could not read local kubeconfig contexts."))
    return () => {
      cancelled = true
    }
  }, [])

  const set = (k: keyof typeof EMPTY, v: string) => {
    setForm((f) => ({ ...f, [k]: v }))
    setError(null)
  }

  const onAdd = (e: React.FormEvent) => {
    e.preventDefault()
    const m = { name: form.name.trim(), context: form.context.trim(), namespace: form.namespace.trim(), label: form.label.trim() }
    const problem = validateMonitorInput(m)
    if (problem) return setError(problem)
    if (monitors.length >= MAX_MONITORS) return setError(`You can monitor up to ${MAX_MONITORS} resources.`)
    if (monitors.some((x) => x.context === m.context && x.namespace === m.namespace && x.label === m.label)) {
      return setError("That resource is already being monitored.")
    }
    addPodMonitor(m)
    setForm(EMPTY)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Monitors</CardTitle>
        <div className="inline-flex w-fit rounded-lg border p-0.5" role="group" aria-label="Monitor type">
          {KINDS.map((k) => (
            <Button key={k.kind} size="sm" variant={kind === k.kind ? "default" : "ghost"} aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>
              {k.label}
            </Button>
          ))}
        </div>
        {kind === "pods" ? (
          <p className="text-sm text-muted-foreground">
            The Dashboard runs <code className="font-mono">kubectl get pods -n &lt;namespace&gt; --context &lt;context&gt; -o json</code> once per namespace and
            picks out the pods each resource below selects by its label, using the kubeconfig on this machine. No pods found means the resource is down.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            The Dashboard runs <code className="font-mono">curl -sIL &lt;weblink&gt;</code> for each link below and compares the final HTTP status line (after redirects)
            (e.g. <code className="font-mono">HTTP/1.1 200 OK</code>) with the status you expect. A different status is degraded; no answer is down.
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {kind === "http" ? <HttpMonitorSettings /> : (<>
        <form onSubmit={onAdd} className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium">
            <span>Context name</span>
            <Input value={form.context} onChange={(e) => set("context", e.target.value)} list="kube-contexts" placeholder="my-cluster" autoComplete="off" required />
            <datalist id="kube-contexts">
              {contexts.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <span className="block text-xs font-normal text-muted-foreground">
              {contextsNote ?? (contexts.length ? `${contexts.length} contexts found in your kubeconfig.` : "Local kubeconfig context.")}
            </span>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Namespace</span>
            <Input value={form.namespace} onChange={(e) => set("namespace", e.target.value)} placeholder="production" autoComplete="off" required />
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Label</span>
            <Input value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="app=my-service" autoComplete="off" required />
            <span className="block text-xs font-normal text-muted-foreground">A label selector, passed to -l.</span>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Display name (optional)</span>
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Checkout API" autoComplete="off" />
          </label>
          <div className="sm:col-span-2 flex items-center gap-3">
            <Button type="submit">
              <Plus data-icon="inline-start" />
              Add resource
            </Button>
            {error && <span className="text-sm text-destructive">{error}</span>}
          </div>
        </form>

        <div className="space-y-2 border-t pt-4">
          <p className="text-sm font-medium">Monitored resources ({monitors.length})</p>
          {monitors.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet. Add one above.</p>
          ) : (
            <ul className="space-y-2">
              {monitors.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-medium">{m.name || m.label}</p>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {m.context} · {m.namespace} · {m.label}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon-sm" onClick={() => removePodMonitor(m.id)} aria-label={`Remove ${m.name || m.label}`}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        </>)}
        <p className="text-xs text-muted-foreground">Monitors are stored in this browser and applied immediately.</p>
      </CardContent>
    </Card>
  )
}
