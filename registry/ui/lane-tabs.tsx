import * as React from "react"
import { cn } from "cn"

import { Badge, type BadgeTone } from "@/components/ui/badge"

/**
 * LaneTabs (design-guide G17; registry-requests; 06-operations-board):
 * Single-lane selector for narrow board containers: equal-width tabs with stacked lane name,
 * tabular count, optional status dot when a lane holds something waiting/stuck, and a 2px
 * primary bottom bar on the active lane.
 */

function LaneTabs({
  label = "Board lanes",
  className,
  ...props
}: React.ComponentProps<"div"> & { label?: string }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      data-slot="lane-tabs"
      className={cn(
        "grid w-full shrink-0 grid-flow-col auto-cols-fr border-b border-border bg-background px-1",
        className,
      )}
      {...props}
    />
  )
}

function LaneTab({
  active = false,
  count,
  tone,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  active?: boolean
  count?: number
  /** Optional status dot tone shown beside the count when the lane holds a held/warning item. */
  tone?: Exclude<BadgeTone, "neutral">
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-slot="lane-tab"
      data-active={active ? "true" : "false"}
      className={cn(
        "-mb-px flex min-w-0 cursor-pointer flex-col items-center gap-0 border-b-2 border-transparent px-1 pt-2 pb-1.5 type-label text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[active=true]:border-primary data-[active=true]:text-foreground",
        className,
      )}
      {...props}
    >
      <span className="max-w-full truncate font-medium">{children}</span>
      {count !== undefined && (
        <span className="inline-flex items-center gap-1 tabular-nums">
          {tone && <Badge bare size="xs" tone={tone} aria-hidden="true" />}
          <span>{count}</span>
        </span>
      )}
    </button>
  )
}

export { LaneTabs, LaneTab }
