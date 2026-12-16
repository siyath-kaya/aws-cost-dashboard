"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Cloud, Settings, BrainCircuit, LayoutDashboard, Menu, Server, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { ThemeToggle } from "@/components/ThemeToggle"

const links = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/infra", label: "Infra Costs", icon: Server },
  { href: "/bedrock", label: "Bedrock Usage", icon: BrainCircuit },
  { href: "/settings", label: "Settings", icon: Settings },
]

// The sidebar's contents, shared by the desktop sidebar and the mobile menu so they stay identical.
function SidebarContent({ pathname, onClose }: { pathname: string; onClose?: () => void }) {
  return (
    <>
      <div className="flex items-center gap-2 px-4 py-6">
        <Cloud className="h-6 w-6 text-sky-600" />
        <span className="font-semibold tracking-tight">AWS Cost Analyzer</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-1 px-2">
        {links.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              onClick={onClose}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          )
        })}
      </nav>

      <div className="flex items-center justify-between border-t px-4 py-4">
        <span className="text-sm text-muted-foreground">Theme</span>
        <ThemeToggle />
      </div>
    </>
  )
}

export function Sidebar() {
  const pathname = usePathname()
  // The menu is open only for the page it was opened on, so navigating (links, back button) closes it.
  const [openFor, setOpenFor] = useState<string | null>(null)
  const open = openFor === pathname
  const close = () => setOpenFor(null)

  // Escape closes the menu, and the page behind it doesn't scroll while it is open.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenFor(null)
    document.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  return (
    <>
      {/* Desktop: the fixed sidebar. */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r bg-card md:flex">
        <SidebarContent pathname={pathname} />
      </aside>

      {/* Mobile: a top bar with the hamburger button on the left. */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b bg-card px-3 py-2 md:hidden">
        <button
          type="button"
          onClick={() => setOpenFor(pathname)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors hover:bg-muted"
        >
          <Menu className="h-5 w-5" />
        </button>
        <Cloud className="h-5 w-5 text-sky-600" />
        <span className="font-semibold tracking-tight">AWS Cost Analyzer</span>
      </header>

      {/* Mobile menu: slides in from the left over a dimmed backdrop; same contents as the desktop sidebar. */}
      <div className={cn("fixed inset-0 z-40 md:hidden", open ? "visible" : "invisible delay-300")} aria-hidden={!open}>
        <div
          onClick={close}
          className={cn("absolute inset-0 bg-black/50 transition-opacity duration-300", open ? "opacity-100" : "opacity-0")}
        />
        <aside
          id="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className={cn(
            "absolute inset-y-0 left-0 flex w-64 max-w-[80vw] flex-col border-r bg-card shadow-xl transition-transform duration-300 ease-out",
            open ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <SidebarContent pathname={pathname} onClose={close} />
        </aside>
      </div>
    </>
  )
}
