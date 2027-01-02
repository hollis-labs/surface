import * as React from "react"
import { cn } from "cn"
import { ChevronRightIcon } from "lucide-react"

import type { BadgeTone } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CardWell } from "@/components/ui/card"

/**
 * Timeline (docs/taste.md §13, 01-agent-chat):
 * One timeline everywhere — a turn's activity, a record's history, a request's trail.
 * Thin vertical spine, small icon or pin per event, one-line sentence with inline chip/facts,
 * right-aligned tabular time column, full-row clickable detail well (no separate Detail button),
 * and "N more" folding.
 */

function Timeline({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="timeline" className={cn("@container/timeline flex min-w-0 flex-col", className)} {...props} />
}

function TimelineGroup({
  label,
  index,
  title,
  meta,
  collapsible = false,
  open: controlledOpen,
  onOpenChange,
  defaultOpen = true,
  divided = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  label?: React.ReactNode
  /** Optional tabular index for turn-grouped timelines (e.g. "01", "02"). */
  index?: React.ReactNode
  /** Optional turn heading (clamped to 2 lines) used with collapsible turn groups. */
  title?: React.ReactNode
  /** Optional inline metadata beside the turn heading (e.g. "· 3 steps · running"). */
  meta?: React.ReactNode
  collapsible?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  defaultOpen?: boolean
  /** Renders a crisp hairline divider above subsequent groups. */
  divided?: boolean
}) {
  const [localOpen, setLocalOpen] = React.useState(defaultOpen)
  const open = controlledOpen ?? localOpen
  const hasTurnHeader = collapsible || title !== undefined

  return (
    <section
      data-slot="timeline-group"
      className={cn(
        "flex min-w-0 flex-col gap-1",
        divided && "mt-2 border-t border-border pt-2 first:mt-0 first:border-t-0 first:pt-0",
        !divided && "mt-3 first:mt-0",
        className,
      )}
      {...props}
    >
      {hasTurnHeader ? (
        <button
          type="button"
          data-slot="timeline-group-header"
          aria-expanded={open}
          onClick={() => {
            if (controlledOpen === undefined) setLocalOpen(!open)
            onOpenChange?.(!open)
          }}
          className="flex min-h-7 w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {index !== undefined && (
            <span className="w-4 shrink-0 text-center font-mono type-label leading-4 text-muted-foreground tabular-nums">
              {index}
            </span>
          )}
          <span className="line-clamp-2 min-w-0 flex-1 type-chrome text-foreground">{title}</span>
          {meta && (
            <span className="inline-flex shrink-0 items-center gap-1.5 type-label leading-4 text-muted-foreground tabular-nums">
              {meta}
            </span>
          )}
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              "mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
              open && "rotate-90",
            )}
          />
        </button>
      ) : (
        label && (
          <div data-slot="timeline-group-label" className="type-label type-eyebrow text-muted-foreground">
            {label}
          </div>
        )
      )}
      {(!hasTurnHeader || open) && <ol className="relative flex min-w-0 flex-col pt-0.5">{children}</ol>}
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
  detailFooter,
  detailLabel: _detailLabel,
  followOpen,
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
  /** Collapsible detail well (quote, output, error) revealed by clicking the step row. */
  detail?: React.ReactNode
  /** Optional quiet action/meta row rendered beneath the detail well (e.g. Re-run, exit code). */
  detailFooter?: React.ReactNode
  /** Kept for compatibility; detail toggles from the entire step row (no separate Detail button). */
  detailLabel?: string
  defaultOpen?: boolean
  /** Follow the latest step until the reader chooses a state for this row. */
  followOpen?: boolean
}) {
  const [manualOpen, setManualOpen] = React.useState<boolean>()
  const [initialOpen, setOpen] = React.useState(defaultOpen)
  const open = manualOpen ?? followOpen ?? initialOpen
  React.useEffect(() => {
    if (defaultOpen) setOpen(true)
  }, [defaultOpen])
  const hasDetail = detail !== undefined && detail !== null

  const node = icon ?? (
    <span
      aria-hidden="true"
      className={cn(
        "block size-2 shrink-0 rounded-full border",
        active ? "border-foreground bg-foreground" : TIMELINE_PIN_TONE[tone],
      )}
    />
  )

  return (
    <li
      data-slot="timeline-item"
      data-tone={tone}
      data-open={hasDetail && open ? "true" : undefined}
      className={cn(
        "group/timeline-item relative flex min-w-0 flex-col",
        hasDetail ? "pb-0.5 last:pb-0" : "pb-2.5 last:pb-0",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-5 bottom-0 w-px bg-border-raised group-last/timeline-item:hidden",
          hasDetail ? "left-[13.5px]" : "left-[6.5px]",
        )}
      />
      {hasDetail ? (
        <button
          type="button"
          data-slot="timeline-toggle"
          aria-expanded={open}
          onClick={() => followOpen === undefined ? setOpen(!open) : setManualOpen(!open)}
          className="group/timeline-row relative flex min-h-7 w-full min-w-0 cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <span
            data-slot="timeline-node"
            className={cn(
              "relative z-10 mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-popover text-muted-foreground transition-colors group-hover/timeline-row:bg-accent [&_svg]:size-3",
              open && "text-foreground",
            )}
          >
            {node}
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 type-body wrap-anywhere text-foreground">
            {children}
          </span>
          {(duration || time) && (
            <span className="flex shrink-0 items-baseline gap-2 pt-0.5 font-mono type-label text-muted-foreground tabular-nums">
              {duration && <span>{duration}</span>}
              {time && <span>{time}</span>}
            </span>
          )}
        </button>
      ) : (
        <div className="relative flex min-w-0 items-start gap-2.5">
          <span
            data-slot="timeline-node"
            className="relative z-10 flex w-3.5 shrink-0 flex-col items-center pt-[6px] text-muted-foreground [&_svg]:size-3"
          >
            {node}
          </span>
          <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 type-body text-foreground">
              {children}
            </div>
            {(duration || time) && (
              <div className="flex shrink-0 items-baseline gap-2 font-mono type-label text-muted-foreground tabular-nums">
                {duration && <span>{duration}</span>}
                {time && <span>{time}</span>}
              </div>
            )}
          </div>
        </div>
      )}
      {hasDetail && open && (
        <div className="mt-0.5 mr-1.5 mb-2 ml-7.5 flex flex-col gap-1.5">
          <CardWell data-slot="timeline-detail" compact className="min-w-0 has-[>[data-slot=conversation-output]]:p-0">
            {detail}
          </CardWell>
          {detailFooter && (
            <div data-slot="timeline-detail-footer" className="flex items-center gap-1.5">
              {detailFooter}
            </div>
          )}
        </div>
      )}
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
  return (
    <>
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
        <Button type="button" variant="ghost" size="xs" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronRightIcon aria-hidden="true" className={cn(expanded && "rotate-90")} />
          {label ?? `${count} more`}
        </Button>
      </li>
      {expanded && children}
    </>
  )
}

export { Timeline, TimelineGroup, TimelineItem, TimelineFold }
