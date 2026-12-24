"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

// A shadcn tooltip around one element: <Tip content="full text"><p className="truncate">full text</p></Tip>.
// Replaces the browser's plain `title` tooltip.
export function Tip({ content, children }: { content: React.ReactNode; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{content}</TooltipContent>
    </Tooltip>
  )
}
