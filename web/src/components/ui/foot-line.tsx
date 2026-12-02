import * as React from "react"
import { cn } from "cn"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

/**
 * Pinned foot line (design-guide G4/G5): sits outside a pane, sidebar, or window scroller with a
 * hairline above, muted counts in words on the left, and at most one quiet trailing action (or the
 * window's single primary action when variant="action-bar").
 */
function FootLine({
  className,
  variant = "pane",
  ...props
}: React.ComponentProps<"footer"> & {
  /** "pane" is a compact 32px footer; "peek" is a right-hand peek action footer (p-3); "action-bar" is the window-level action bar. */
  variant?: "pane" | "peek" | "action-bar"
}) {
  return (
    <footer
      data-slot="foot-line"
      data-variant={variant}
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border type-label text-muted-foreground tabular-nums",
        variant === "action-bar"
          ? "min-h-10 bg-card px-3.5 py-1.5"
          : variant === "peek"
            ? "bg-background p-3"
            : "min-h-8 bg-card/50 px-3 py-1",
        className,
      )}
      {...props}
    />
  )
}

function FootLineCounts({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="foot-line-counts"
      className={cn("flex min-w-0 flex-wrap items-center gap-2 truncate", className)}
      {...props}
    />
  )
}

function FootLineActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="foot-line-actions"
      className={cn("ml-auto flex shrink-0 items-center gap-1.5", className)}
      {...props}
    />
  )
}

/**
 * Held arrival marker (design-guide G4): sits directly above a FootLine when new items arrive while
 * the user is working. Never moves the list, steals focus, or changes selection until revealed.
 */
function ArrivalMarker({
  count,
  message,
  actionLabel = "Show",
  onReveal,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  count: number
  /** Plain explanation, e.g. "came in while you were answering". */
  message?: string
  actionLabel?: string
  onReveal?: () => void
}) {
  if (count <= 0) return null
  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="arrival-marker"
      className={cn(
        "flex shrink-0 items-center justify-between gap-2 border-t border-border bg-accent/60 px-3 py-1 type-label text-foreground tabular-nums",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-1.5 truncate">
        <Badge bare size="xs" tone="attention" aria-hidden="true" />
        <span className="truncate">
          {count} new{message ? ` · ${message}` : ""}
        </span>
      </span>
      {onReveal && (
        <Button variant="ghost" size="xs" onClick={onReveal}>
          {actionLabel}
        </Button>
      )}
    </div>
  )
}

export { FootLine, FootLineCounts, FootLineActions, ArrivalMarker }
