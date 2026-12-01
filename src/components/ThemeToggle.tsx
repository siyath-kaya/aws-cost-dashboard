"use client"

import { Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"

// The initial theme is applied by the inline script in layout.tsx (no flash).
// Icons switch via CSS, so no React state is needed.
export function ThemeToggle() {
  const toggle = () => {
    const isDark = document.documentElement.classList.toggle("dark")
    try {
      localStorage.setItem("theme", isDark ? "dark" : "light")
    } catch {}
  }

  return (
    <Button variant="outline" size="icon" onClick={toggle} aria-label="Toggle dark mode">
      <Sun className="hidden h-4 w-4 dark:block" />
      <Moon className="h-4 w-4 dark:hidden" />
    </Button>
  )
}
