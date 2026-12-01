"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, addDays, addMonths, subMonths, isSameMonth, isSameDay, isWithinInterval } from "date-fns"

interface CalendarProps {
  selected?: Date
  onSelect: (date: Date) => void
  disabled?: boolean
  initialFocus?: boolean
  fromDate?: Date
  toDate?: Date
}

function Calendar({
  selected,
  onSelect,
  disabled,
  initialFocus,
  fromDate,
  toDate,
}: CalendarProps) {
  const [month, setMonth] = React.useState(() => selected || new Date())

  const days = React.useMemo(() => {
    const start = startOfWeek(startOfMonth(month))
    const end = endOfWeek(endOfMonth(month))
    const days = []
    let day = start
    while (day <= end) {
      days.push(day)
      day = addDays(day, 1)
    }
    return days
  }, [month])

  const handleSelect = (day: Date) => {
    if (disabled) return
    if (fromDate && day < startOfDay(fromDate)) return
    if (toDate && day > endOfDay(toDate)) return
    onSelect(day)
  }

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)

  return (
    <div className="w-64 p-3 space-y-4">
      <div className="flex items-center justify-between">
        <button
          className={cn(buttonVariants({ variant: "outline", size: "icon" }))}
          onClick={() => setMonth(subMonths(month, 1))}
          disabled={disabled}
          aria-label="Previous month"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="font-medium">{format(month, "MMMM yyyy")}</span>
        <button
          className={cn(buttonVariants({ variant: "outline", size: "icon" }))}
          onClick={() => setMonth(addMonths(month, 1))}
          disabled={disabled}
          aria-label="Next month"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0 text-center text-sm">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
          <div key={day} className="text-muted-foreground py-1">
            {day}
          </div>
        ))}
        {days.map((day) => (
          <button
            key={day.toISOString()}
            type="button"
            className={cn(
              "h-9 w-9 text-center p-0 rounded-md",
              isSameMonth(day, month) ? "text-foreground" : "text-muted-foreground",
              selected && isSameDay(day, selected) && "bg-primary text-primary-foreground",
              (fromDate && day < startOfDay(fromDate)) ||
              (toDate && day > endOfDay(toDate)) ||
              disabled
                ? "opacity-50 pointer-events-none"
                : "hover:bg-accent hover:text-accent-foreground"
            )}
            onClick={() => handleSelect(day)}
            disabled={disabled || (fromDate && day < startOfDay(fromDate)) || (toDate && day > endOfDay(toDate))}
          >
            {format(day, "d")}
          </button>
        ))}
      </div>
    </div>
  )
}

export { Calendar }