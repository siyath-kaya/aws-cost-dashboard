"use client"

import { useState } from "react"
import { Pencil, RotateCcw, Tag, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  COLOR_NAMES, LABEL_COLORS, MAX_RULES, LabelColor,
  removeImageLabelRule, resetImageLabelRules, saveImageLabelRule, useImageLabelRules,
} from "@/lib/imageLabels"
import { cn } from "@/lib/utils"

// Manage the labels shown in the image column: text the image name must contain, the label, and its colour.
export function ImageLabelsDialog() {
  const rules = useImageLabelRules()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [match, setMatch] = useState("")
  const [label, setLabel] = useState("")
  const [color, setColor] = useState<LabelColor>("emerald")

  const clearForm = () => {
    setEditingId(null)
    setMatch("")
    setLabel("")
    setColor("emerald")
  }
  const edit = (id: string) => {
    const r = rules.find((x) => x.id === id)
    if (!r) return
    setEditingId(id)
    setMatch(r.match)
    setLabel(r.label)
    setColor(r.color)
  }
  const canSave = match.trim() !== "" && label.trim() !== "" && (editingId !== null || rules.length < MAX_RULES)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSave) return
    saveImageLabelRule({ id: editingId ?? undefined, match: match.trim(), label: label.trim(), color })
    clearForm()
  }

  return (
    <Dialog onOpenChange={(open) => !open && clearForm()}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Tag data-icon="inline-start" />
          Image labels
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Image labels</DialogTitle>
          <DialogDescription>
            An image gets a badge for every rule below whose text its name contains, so it can have several. Images that match no rule are labelled &quot;other&quot;.
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2">
          {rules.length === 0 && <li className="text-sm text-muted-foreground">No rules. Every image is labelled &quot;other&quot;.</li>}
          {rules.map((r) => (
            <li key={r.id} className={cn("flex items-center gap-3 rounded-md border p-2", editingId === r.id && "border-ring")}>
              <Badge variant="outline" className={cn("shrink-0", LABEL_COLORS[r.color].badge)}>{r.label}</Badge>
              <span className="min-w-0 flex-1 truncate font-mono text-xs" title={r.match}>{r.match}</span>
              <Button variant="ghost" size="icon-sm" onClick={() => edit(r.id)} aria-label={`Edit the ${r.label} rule`}>
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  removeImageLabelRule(r.id)
                  if (editingId === r.id) clearForm()
                }}
                aria-label={`Remove the ${r.label} rule`}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>

        <form onSubmit={submit} className="space-y-3 border-t pt-4">
          <p className="text-sm font-medium">{editingId ? "Edit rule" : "Add a rule"}</p>
          <div className="space-y-1">
            <label htmlFor="label-match" className="text-xs text-muted-foreground">Image name contains</label>
            <Input id="label-match" value={match} onChange={(e) => setMatch(e.target.value)} placeholder="123456789012.dkr.ecr.us-east-1.amazonaws.com" className="h-9 font-mono text-xs" />
          </div>
          <div className="space-y-1">
            <label htmlFor="label-text" className="text-xs text-muted-foreground">Label</label>
            <Input id="label-text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="kaya" maxLength={24} className="h-9" />
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-muted-foreground">Colour</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Label colour">
              {COLOR_NAMES.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={c}
                  title={c}
                  onClick={() => setColor(c)}
                  className={cn(
                    "h-6 w-6 rounded-full ring-offset-2 ring-offset-popover transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    LABEL_COLORS[c].swatch,
                    color === c && "ring-2 ring-foreground"
                  )}
                />
              ))}
            </div>
          </fieldset>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">Preview</span>
            <Badge variant="outline" className={LABEL_COLORS[color].badge}>{label.trim() || "label"}</Badge>
            <div className="ml-auto flex gap-2">
              {editingId && <Button type="button" variant="outline" onClick={clearForm}>Cancel</Button>}
              <Button type="submit" disabled={!canSave}>{editingId ? "Save changes" : "Add rule"}</Button>
            </div>
          </div>
        </form>

        <DialogFooter className="border-t pt-4">
          <p className="text-xs text-muted-foreground">Saved in this browser.</p>
          <Button variant="ghost" size="sm" onClick={() => { resetImageLabelRules(); clearForm() }}>
            <RotateCcw data-icon="inline-start" />
            Reset to defaults
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
