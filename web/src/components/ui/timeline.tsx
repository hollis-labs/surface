import * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react"

import type { BadgeTone } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CardWell } from "@/components/ui/card"

/**
 * Timeline (docs/taste.md §13):
 * One timeline everywhere — a turn's activity, a record's history, a request's trail.
 * Thin vertical spine, small icon or Badge dot per event, one-line sentence with inline chip,
 * right-aligned tabular time column, collapsible detail well beneath, and "N more" folding.
 */

function Timeline({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="timeline" className={cn("flex min-w-0 flex-col gap-3", className)} {...props} />
}

function TimelineGroup({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"section"> & {
  label?: React.ReactNode
}) {
  return (
    <section data-slot="timeline-group" className={cn("flex min-w-0 flex-col gap-1", className)} {...props}>
      {label && (
        <div data-slot="timeline-group-label" className="type-label type-eyebrow text-muted-foreground">
          {label}
        </div>
      )}
      <ol className="relative flex min-w-0 flex-col">{children}</ol>
    </section>
  )
}

const TIMELINE_PIN_TONE: Record<BadgeTone, string> = {
  neutral: "border-muted-foreground bg-background",
  info: "border-foreground bg-foreground",
  success: "border-success bg-success",
  warning: "border-warning bg-warning",
  attention: "border-attention bg-attention",
  destructive: "border-destructive bg-destructive",
}

function TimelineItem({
  icon,
  tone = "neutral",
  active = false,
  time,
  duration,
  detail,
  detailLabel,
  defaultOpen = false,
  className,
  children,
  ...props
}: React.ComponentProps<"li"> & {
  icon?: React.ReactNode
  tone?: BadgeTone
  /** Highlights the latest event pin as solid foreground (06-operations-board timeline). */
  active?: boolean
  /** Right-aligned tabular mono timestamp. */
  time?: React.ReactNode
  /** Optional elapsed duration shown quietly beside the timestamp. */
  duration?: React.ReactNode
  /** Collapsible detail well (quote, output, error, actions) shown beneath the sentence. */
  detail?: React.ReactNode
  detailLabel?: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = React.useState(defaultOpen)
  const hasDetail = detail !== undefined && detail !== null

  return (
    <li
      data-slot="timeline-item"
      data-tone={tone}
      className={cn("group/timeline-item relative flex min-w-0 gap-2.5", className)}
      {...props}
    >
      <div
        data-slot="timeline-node"
        className="flex w-3.5 shrink-0 flex-col items-center pt-[6px] text-muted-foreground [&_svg]:size-3"
      >
        {icon ?? (
          <span
            aria-hidden="true"
            className={cn(
              "block size-2 shrink-0 rounded-full border",
              active ? "border-foreground bg-foreground" : TIMELINE_PIN_TONE[tone],
            )}
          />
        )}
        <span
          aria-hidden="true"
          className="mt-1 w-px flex-1 bg-border-raised group-last/timeline-item:hidden"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-2.5 group-last/timeline-item:pb-0">
        <div className="flex min-w-0 items-baseline justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 type-body text-foreground">
            {children}
            {hasDetail && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
              >
                {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
                {detailLabel ?? (open ? "Hide" : "Detail")}
              </Button>
            )}
          </div>
          {(duration || time) && (
            <div className="flex shrink-0 items-baseline gap-2 font-mono type-label text-muted-foreground tabular-nums">
              {duration && <span>{duration}</span>}
              {time && <span>{time}</span>}
            </div>
          )}
        </div>
        {hasDetail && open && (
          <CardWell data-slot="timeline-detail" tone={tone === "destructive" ? "destructive" : undefined}>
            {detail}
          </CardWell>
        )}
      </div>
    </li>
  )
}

function TimelineFold({
  count,
  label,
  defaultExpanded = false,
  children,
  className,
}: {
  count: number
  label?: string
  defaultExpanded?: boolean
  children: React.ReactNode
  className?: string
}) {
  const [expanded, setExpanded] = React.useState(defaultExpanded)
  if (expanded) return <>{children}</>
  return (
    <li
      data-slot="timeline-fold"
      className={cn(
        "relative flex min-w-0 items-center gap-2.5 pb-2.5 last:pb-0 before:absolute before:top-3.5 before:bottom-0 before:left-[6.5px] before:w-px before:bg-border-raised last:before:hidden",
        className,
      )}
    >
      <div className="relative z-10 flex w-3.5 shrink-0 items-center justify-center">
        <span aria-hidden="true" className="block size-[7px] rounded-full border border-muted-foreground bg-background" />
      </div>
      <Button type="button" variant="ghost" size="xs" onClick={() => setExpanded(true)}>
        {label ?? `${count} more`}
      </Button>
    </li>
  )
}

export { Timeline, TimelineGroup, TimelineItem, TimelineFold }
