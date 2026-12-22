"use client"

import { useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DEFAULT_EXPECTED_STATUS, MAX_HTTP_MONITORS, hostOf, validateHttpMonitorInput } from "@/lib/httpHealth"
import { addHttpMonitor, removeHttpMonitor, useHttpMonitors } from "@/lib/httpMonitors"

const EMPTY = { name: "", url: "", expectedStatus: String(DEFAULT_EXPECTED_STATUS) }

// The HTTP health check half of the monitors card: one web link is added at a time, together they are what the
// Dashboard's HTTP health section checks. Changes apply immediately (they are not part of the Save button).
export function HttpMonitorSettings() {
  const monitors = useHttpMonitors()
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)

  const set = (k: keyof typeof EMPTY, v: string) => {
    setForm((f) => ({ ...f, [k]: v }))
    setError(null)
  }

  const onAdd = (e: React.FormEvent) => {
    e.preventDefault()
    const m = { name: form.name.trim(), url: form.url.trim(), expectedStatus: Number(form.expectedStatus) }
    const problem = validateHttpMonitorInput(m)
    if (problem) return setError(problem)
    if (monitors.length >= MAX_HTTP_MONITORS) return setError(`You can check up to ${MAX_HTTP_MONITORS} links.`)
    if (monitors.some((x) => x.url === m.url)) return setError("That link is already being checked.")
    addHttpMonitor(m)
    setForm(EMPTY)
  }

  return (
    <>
      <form onSubmit={onAdd} className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
          <span>Web link</span>
          <Input value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://example.com/health" autoComplete="off" inputMode="url" required />
          <span className="block text-xs font-normal text-muted-foreground">Must start with http:// or https://. Redirects are not followed.</span>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Display name (optional)</span>
          <Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Checkout API" autoComplete="off" />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Expected status</span>
          <Input value={form.expectedStatus} onChange={(e) => set("expectedStatus", e.target.value)} inputMode="numeric" placeholder="200" autoComplete="off" required />
          <span className="block text-xs font-normal text-muted-foreground">The HTTP status that counts as up, e.g. 200.</span>
        </label>
        <div className="sm:col-span-2 flex items-center gap-3">
          <Button type="submit">
            <Plus data-icon="inline-start" />
            Add link
          </Button>
          {error && <span className="text-sm text-destructive">{error}</span>}
        </div>
      </form>

      <div className="space-y-2 border-t pt-4">
        <p className="text-sm font-medium">Checked links ({monitors.length})</p>
        {monitors.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet. Add one above.</p>
        ) : (
          <ul className="space-y-2">
            {monitors.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{m.name || hostOf(m.url)}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {m.url} · expects {m.expectedStatus}
                  </p>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => removeHttpMonitor(m.id)} aria-label={`Remove ${m.name || hostOf(m.url)}`}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}
