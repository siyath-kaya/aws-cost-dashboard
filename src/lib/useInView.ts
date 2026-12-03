"use client"

import { useEffect, useRef, useState } from "react"

// True once the referenced element has scrolled into view. It stays true afterwards, so an
// entrance animation plays once, when the user can actually see it.
export function useInView<T extends Element>(threshold = 0.4) {
  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === "undefined") {
      const id = requestAnimationFrame(() => setInView(true)) // no observer support: just show it
      return () => cancelAnimationFrame(id)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { threshold }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [threshold])

  return [ref, inView] as const
}
