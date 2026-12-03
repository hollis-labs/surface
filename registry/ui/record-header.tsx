import * as React from "react"
import { cn } from "cn"

/**
 * RecordHeader (design-guide G3 & G18; registry-requests):
 * Object-level header for a record, request, or item detail pane. Separates object controls
 * (eyebrow with kind, id, state, held changes, and menu) from window-level ViewHeader controls.
 */

function RecordHeader({ className, ...props }: React.ComponentProps<"header">) {
  return (
    <header
      data-slot="record-header"
      className={cn("flex shrink-0 flex-col gap-1.5 border-b border-border bg-background px-4 py-3", className)}
      {...props}
    />
  )
}

function RecordHeaderEyebrow({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="record-header-eyebrow"
      className={cn("flex min-w-0 flex-wrap items-center gap-2 type-label text-muted-foreground", className)}
      {...props}
    />
  )
}

function RecordHeaderActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="record-header-actions"
      className={cn("ml-auto flex shrink-0 items-center gap-1.5", className)}
      {...props}
    />
  )
}

function RecordHeaderTitle({
  compact = false,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Use title scale (15px) inside split/request panes instead of full-page heading scale (20px). */
  compact?: boolean
}) {
  return (
    <div
      data-slot="record-header-title"
      className={cn("min-w-0 text-foreground wrap-break-word", compact ? "type-title" : "type-heading", className)}
      {...props}
    />
  )
}

function RecordHeaderFacts({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="record-header-facts"
      className={cn("flex min-w-0 flex-wrap items-center gap-2 type-label text-muted-foreground", className)}
      {...props}
    />
  )
}

export { RecordHeader, RecordHeaderEyebrow, RecordHeaderActions, RecordHeaderTitle, RecordHeaderFacts }
