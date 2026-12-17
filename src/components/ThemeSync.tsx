"use client"

import { useLayoutEffect } from "react"

// Applies the saved theme as soon as the page hydrates (before the browser paints that update). The inline
// script in layout.tsx is delivered through Next's script loader, which doesn't reliably run before React
// takes over <html>, so on its own the page could stay light even with "dark" saved in localStorage.
// Same rule as that script: a saved choice wins, otherwise follow the OS setting.
export function ThemeSync() {
  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem("theme")
      const dark = saved === "dark" || (saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
      document.documentElement.classList.toggle("dark", dark)
    } catch {}
  }, [])
  return null
}
