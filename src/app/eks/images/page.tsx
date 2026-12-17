"use client"

import { useEffect, useMemo, useState } from "react"
import { Boxes, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ImageLabelsDialog } from "@/components/ImageLabelsDialog"
import { labelsFor, useImageLabelRules } from "@/lib/imageLabels"
import type { ClusterImagesResult, ImageRow } from "@/lib/clusterImagesService"

const DEFAULT_CONTEXT = "kaya-dev"

// One column per key of the rows the service returns.
const COLUMNS: { key: keyof ImageRow; label: string }[] = [
  { key: "namespace", label: "namespace" },
  { key: "deployment", label: "deployment" },
  { key: "container", label: "container" },
  { key: "image", label: "image" },
]

export default function ClusterImagesPage() {
  const labelRules = useImageLabelRules()
  const [result, setResult] = useState<ClusterImagesResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [contexts, setContexts] = useState<string[]>([])
  const [context, setContext] = useState(DEFAULT_CONTEXT)
  const [contextsError, setContextsError] = useState<string | null>(null)
  const [labelFilter, setLabelFilter] = useState("") // "" = all labels
  const [namespaceFilter, setNamespaceFilter] = useState("") // "" = all namespaces

  // Filter choices come from the loaded rows (with counts). A choice that no longer exists after a reload
  // (another context, a removed label rule) counts as "all".
  const { labelOptions, namespaceOptions, visibleRows, activeLabel, activeNamespace } = useMemo(() => {
    const rows = result?.rows ?? []
    const labels = new Map<string, number>()
    const namespaces = new Map<string, number>()
    for (const r of rows) {
      for (const { label } of labelsFor(r.image, labelRules)) labels.set(label, (labels.get(label) ?? 0) + 1) // an image counts under each of its labels
      namespaces.set(r.namespace, (namespaces.get(r.namespace) ?? 0) + 1)
    }
    const activeLabel = labels.has(labelFilter) ? labelFilter : ""
    const activeNamespace = namespaces.has(namespaceFilter) ? namespaceFilter : ""
    return {
      labelOptions: [...labels.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      namespaceOptions: [...namespaces.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      activeLabel,
      activeNamespace,
      visibleRows: rows.filter(
        (r) => (!activeLabel || labelsFor(r.image, labelRules).some((l) => l.label === activeLabel)) && (!activeNamespace || r.namespace === activeNamespace),
      ),
    }
  }, [result, labelRules, labelFilter, namespaceFilter])

  // The kubectl contexts of the local kubeconfig, for the dropdown. kaya-dev is preselected when it exists.
  useEffect(() => {
    fetch("/api/k8s/contexts")
      .then((res) => res.json())
      .then((body: { contexts?: string[]; error?: string }) => {
        const list = body.contexts ?? []
        setContexts(list)
        setContextsError(body.error ?? null)
        setContext((current) => (list.length === 0 || list.includes(current) ? current : list[0]))
      })
      .catch(() => setContextsError("Could not read the kubectl contexts."))
  }, [])

  // Runs when the button is pressed or another context is picked in the dropdown; nothing else triggers it.
  const load = async (forContext: string = context) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/k8s/cluster-images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context: forContext }) })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Request failed")
      setResult(body.data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-6">
      <div className="max-w-screen-2xl mx-auto space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Cluster Images</h1>
            {result && (
              <p className="text-muted-foreground mt-1">
                {result.rows.length} images from context {result.context} · loaded {new Date(result.fetchedAt).toLocaleTimeString()}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <ImageLabelsDialog />
          <Button onClick={() => load()} disabled={loading}>
            {result ? <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} /> : <Boxes data-icon="inline-start" />}
            {loading ? "Loading…" : result ? "Reload" : "Load images"}
          </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="kube-context" className="text-sm font-medium">kubectl context</label>
          <select
            id="kube-context"
            value={context}
            onChange={(e) => {
              setContext(e.target.value)
              load(e.target.value) // picking a context reloads, like pressing the button
            }}
            disabled={loading}
            className="h-9 min-w-56 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {!contexts.includes(context) && <option value={context}>{context}</option>}
            {contexts.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {contextsError && <span className="text-xs text-muted-foreground">{contextsError}</span>}
        </div>

        {error && <div className="rounded-md bg-destructive/10 border border-destructive/20 p-4 text-destructive">{error}</div>}

        {!result && !error && (
          <p className="text-sm text-muted-foreground">
            Press <span className="font-medium">Load images</span> to read the deployments of the cluster with kubectl.
          </p>
        )}

        {result && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {[
              { id: "filter-label", name: "Label", value: activeLabel, set: setLabelFilter, options: labelOptions },
              { id: "filter-namespace", name: "Namespace", value: activeNamespace, set: setNamespaceFilter, options: namespaceOptions },
            ].map((f) => (
              <div key={f.id} className="flex items-center gap-2">
                <label htmlFor={f.id} className="text-sm font-medium">{f.name}</label>
                <select
                  id={f.id}
                  value={f.value}
                  onChange={(e) => f.set(e.target.value)}
                  className="h-9 min-w-40 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">All</option>
                  {f.options.map(([value, count]) => <option key={value} value={value}>{value} ({count})</option>)}
                </select>
              </div>
            ))}
            {(activeLabel || activeNamespace) && (
              <Button variant="ghost" size="sm" onClick={() => { setLabelFilter(""); setNamespaceFilter("") }}>Clear filters</Button>
            )}
            <span className="text-sm text-muted-foreground" aria-live="polite">
              Showing {visibleRows.length} of {result.rows.length}
            </span>
          </div>
        )}

        {result && (
          <Table>
            <TableHeader>
              <TableRow>
                {COLUMNS.map((c) => <TableHead key={c.key}>{c.label}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={COLUMNS.length} className="text-center text-muted-foreground">
                    {result.rows.length === 0 ? "No deployments found." : "No images match the filters."}
                  </TableCell>
                </TableRow>
              ) : (
                visibleRows.map((r) => (
                  <TableRow key={`${r.namespace}/${r.deployment}/${r.container}/${r.image}`}>
                    {COLUMNS.map((c) => (
                      <TableCell key={c.key} className={c.key === "image" ? "py-4 font-mono text-xs whitespace-normal" : "py-4"}>
                        {c.key === "image" ? (
                          <div className="flex flex-col items-start gap-2">
                            <span className="break-all">{r.image}</span>
                            <div className="flex flex-wrap gap-1">
                              {labelsFor(r.image, labelRules).map((l) => (
                                <Badge key={l.label} variant="outline" className={`font-sans ${l.badge}`}>{l.label}</Badge>
                              ))}
                            </div>
                          </div>
                        ) : (
                          r[c.key]
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  )
}
