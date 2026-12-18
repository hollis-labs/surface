import type { ReactNode } from "react"
import { cn } from "cn"
import { ChevronRightIcon } from "lucide-react"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { Item } from "@/components/ui/item"
import { Widget } from "@/components/ui/widget"

const accents = {
  info: "bg-tile-info text-primary",
  success: "bg-tile-success text-success",
  warning: "bg-tile-warning text-warning",
  attention: "bg-tile-attention text-destructive",
  accent: "bg-tile-accent text-primary",
}

type Entry = {
  icon: ReactNode
  tone?: keyof typeof accents
  onOpen: () => void
  disabled?: boolean
}

function Medallion({ icon, tone = "info", large }: Pick<Entry, "icon" | "tone"> & { large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid shrink-0 place-items-center rounded-full border border-current/15",
        large ? "size-9.75" : "size-8",
        accents[tone],
      )}
    >
      {icon}
    </span>
  )
}

/** Use in a TimelineGroup. The entire event opens an external detail surface. */
export function DashboardEvent({
  icon,
  tone,
  source,
  channel,
  time,
  children,
  disabled,
  onOpen,
}: Entry & { source: string; channel?: string; time?: ReactNode; children: ReactNode }) {
  return (
    <li
      data-slot="dashboard-event"
      className="relative min-w-0 rounded-lg hover:bg-muted before:absolute before:top-11 before:-bottom-5 before:left-4 before:w-px before:bg-border last:before:hidden"
    >
      <Item
        as="button"
        disabled={disabled}
        onClick={onOpen}
        className="relative flex-nowrap items-start gap-3.25 py-3.75 pr-2 pl-0"
      >
        <Medallion icon={icon} tone={tone} />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 wrap-anywhere">
          <span className="flex flex-wrap items-baseline gap-x-1.5 type-label text-muted-foreground">
            <span className="font-semibold text-foreground">{source}</span>
            {channel && <span className="type-meta">· &nbsp;{channel}</span>}
            {time && <span className="ml-auto type-meta tabular-nums">{time}</span>}
          </span>
          <span className="type-body font-medium">{children}</span>
        </span>
      </Item>
    </li>
  )
}

/** Bordered list of records with independent actions. */
export function DashboardRecords({ children }: { children: ReactNode }) {
  return (
    <Widget className="gap-0 py-0">
      <div role="list" className="@container/records divide-y divide-border">
        {children}
      </div>
    </Widget>
  )
}

/** In a plain list, use compact rows for notices. In DashboardRecords use
 * detailed rows, which move the actions below the summary on small panes. */
export function DashboardRecord({
  icon,
  tone,
  title,
  description,
  status,
  statusTone = "neutral",
  meta,
  actions,
  compact = false,
  disabled,
  onOpen,
}: Entry & {
  title: string
  description: string
  status?: string
  statusTone?: BadgeTone
  meta?: ReactNode
  actions?: ReactNode
  compact?: boolean
}) {
  const state = status && (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 type-label",
        {
          neutral: "text-muted-foreground",
          success: "text-success",
          warning: "text-warning",
          attention: "text-attention",
          destructive: "text-destructive",
          info: "text-info",
        }[statusTone],
      )}
    >
      <Badge bare size="xs" tone={statusTone} />
      {status}
    </span>
  )
  return (
    <div
      role="listitem"
      data-slot="dashboard-record"
      className={cn(
        "flex min-w-0 items-center hover:bg-muted",
        compact ? "border-b border-border" : "flex-wrap @lg/records:flex-nowrap",
      )}
    >
      <Item
        as="button"
        disabled={disabled}
        onClick={onOpen}
        className={cn(
          "min-w-0 flex-nowrap",
          compact ? "gap-3.75 px-0.5 py-4.25" : "items-start gap-2.5 p-3.5 @lg/records:gap-3.75 @lg/records:p-4.75",
        )}
      >
        {compact ? (
          <span aria-hidden="true" className="shrink-0 text-muted-foreground">
            {icon}
          </span>
        ) : (
          <Medallion icon={icon} tone={tone} large />
        )}
        <span className={cn("flex min-w-0 flex-1 flex-col wrap-anywhere", compact ? "gap-1" : "gap-1.5")}>
          <span
            className={cn(
              "flex flex-wrap items-center gap-x-3",
              compact ? "type-chrome font-semibold" : "type-title text-base leading-5",
            )}
          >
            {title}
            {!compact && state}
          </span>
          <span className={compact ? "type-chrome font-normal text-muted-foreground" : "type-body text-foreground/85"}>
            {description}
          </span>
          {meta && (
            <span className="flex min-h-5.5 flex-wrap items-center gap-1.5 type-meta text-muted-foreground">
              {meta}
            </span>
          )}
        </span>
        {compact && state}
        {compact && <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />}
      </Item>
      {actions && (
        <div className="ml-auto flex items-center gap-0.5 pr-4 @max-lg/records:-mt-2 @max-lg/records:pb-1">
          {actions}
        </div>
      )}
    </div>
  )
}
