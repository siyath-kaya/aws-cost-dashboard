"use client"

import * as React from "react"
import { format } from "date-fns"
import { CalendarIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

interface DateRangePickerProps {
  from: Date
  to: Date
  onChange: (range: { from: Date; to: Date }) => void
  disabled?: boolean
  className?: string
}

// shadcn "Range Picker": a Popover holding a two-month range Calendar. A click on any day starts a new
// range (rather than stretching the current one); the second click completes it and closes the popup.
export function DateRangePicker({ from, to, onChange, disabled, className }: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false)
  const [anchor, setAnchor] = React.useState<Date | null>(null) // first click of a range being picked

  const label =
    from.getTime() === to.getTime() ? format(from, "PPP") : `${format(from, "PP")} – ${format(to, "PP")}`

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        setAnchor(null)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn("w-[300px] justify-start text-left font-normal", className)}
          disabled={disabled}
        >
          <CalendarIcon data-icon="inline-start" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          numberOfMonths={2}
          defaultMonth={from}
          selected={anchor ? { from: anchor, to: undefined } : { from, to }}
          onDayClick={(day) => {
            if (!anchor) {
              setAnchor(day)
              return
            }
            const [start, end] = day < anchor ? [day, anchor] : [anchor, day]
            onChange({ from: start, to: end })
            setAnchor(null)
            setOpen(false)
          }}
          disabled={disabled}
        />
      </PopoverContent>
    </Popover>
  )
}
