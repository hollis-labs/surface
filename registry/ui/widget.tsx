import * as React from "react"
import { cn } from "cn"
import { ArrowUpRightIcon, RefreshCwIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardLead,
  CardTitle,
  CardWell,
  type CardTone,
} from "@/components/ui/card"
import { IconButton } from "@/components/ui/icon-button"
import { MetaLine } from "@/components/ui/meta-line"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Widget primitives (docs/taste.md §8; Surface/ADE Designer ruling 01M8NRB7FRCJT14B1FFNHWXR8W #3).
 * Composed on Card, CardLead, CardWell, MetaLine, Badge, and IconButton (Tooltip) — no second
 * card frame, no hand-drawn dot, no title-only icon buttons.
 */

export type WidgetSize = "sm" | "md" | "lg"
export type WidgetState = "ready" | "loading" | "empty" | "error"

interface WidgetContextValue {
  size: WidgetSize
  state: WidgetState
}

const WidgetContext = React.createContext<WidgetContextValue>({ size: "md", state: "ready" })

function WidgetBoard({
  columns = "auto",
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Number of columns: "auto" adapts by container width (1 / 2 / 3); explicit 1, 2, or 3 locks the track count. */
  columns?: "auto" | 1 | 2 | 3
}) {
  return (
    <div className="@container w-full">
      <div
        data-slot="widget-board"
        data-columns={String(columns)}
        className={cn(
          "grid w-full gap-3",
          columns === "auto" && "grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3",
          columns === 1 && "grid-cols-1",
          columns === 2 && "grid-cols-1 @lg:grid-cols-2",
          columns === 3 && "grid-cols-1 @lg:grid-cols-2 @3xl:grid-cols-3",
          className,
        )}
        {...props}
      />
    </div>
  )
}

function Widget({
  size = "md",
  state = "ready",
  tone,
  selected = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Card>, "size"> & {
  size?: WidgetSize
  state?: WidgetState
  tone?: CardTone
  selected?: boolean
}) {
  const ctx = React.useMemo<WidgetContextValue>(() => ({ size, state }), [size, state])
  return (
    <WidgetContext.Provider value={ctx}>
      <Card
        data-slot="widget"
        data-widget-size={size}
        data-widget-state={state}
        size={size === "sm" ? "sm" : "default"}
        tone={tone}
        selected={selected}
        className={className}
        {...props}
      >
        {children}
      </Card>
    </WidgetContext.Provider>
  )
}

function WidgetHeader({
  icon,
  iconTone,
  title,
  meta,
  openLabel,
  onOpen,
  actions,
  className,
}: {
  icon?: React.ReactNode
  iconTone?: CardTone
  title: React.ReactNode
  meta?: React.ReactNode[]
  /** Accessible tooltip label for the open-module action (rendered with Tooltip via IconButton). */
  openLabel?: string
  onOpen?: () => void
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <CardHeader data-slot="widget-header" className={className}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && <CardLead tone={iconTone}>{icon}</CardLead>}
        <div className="min-w-0 flex-1">
          <CardTitle>{title}</CardTitle>
          {meta && meta.length > 0 && (
            <CardDescription>
              <MetaLine items={meta} />
            </CardDescription>
          )}
        </div>
      </div>
      {(actions || onOpen) && (
        <CardAction>
          <div className="flex items-center gap-1">
            {actions}
            {onOpen && (
              <IconButton
                variant="chrome-icon"
                size="icon-xs"
                label={openLabel ?? "Open view"}
                onClick={onOpen}
                icon={<ArrowUpRightIcon />}
              />
            )}
          </div>
        </CardAction>
      )}
    </CardHeader>
  )
}

function WidgetStatus({
  tone = "neutral",
  message,
  actionLabel,
  onAction,
  className,
}: {
  tone?: "neutral" | "destructive" | "warning"
  message: React.ReactNode
  actionLabel?: string
  onAction?: () => void
  className?: string
}) {
  return (
    <div
      data-slot="widget-status"
      data-tone={tone}
      className={cn("flex min-h-14 flex-col items-start justify-center gap-2 py-1", className)}
    >
      <div className="flex items-start gap-2 type-body text-muted-foreground">
        <Badge bare size="xs" tone={tone} aria-hidden="true" className="mt-1.5" />
        <span>{message}</span>
      </div>
      {actionLabel && onAction && (
        <Button variant="outline" size="xs" onClick={onAction}>
          {tone === "destructive" && <RefreshCwIcon />}
          {actionLabel}
        </Button>
      )}
    </div>
  )
}

function WidgetBody({
  emptyMessage = "Nothing waiting here.",
  emptyActionLabel,
  onEmptyAction,
  emptySlot,
  errorMessage = "Could not load this widget.",
  retryLabel = "Retry",
  onRetry,
  errorSlot,
  className,
  children,
}: {
  emptyMessage?: React.ReactNode
  emptyActionLabel?: string
  onEmptyAction?: () => void
  /** Custom empty-state content; defaults to WidgetStatus with emptyMessage. */
  emptySlot?: React.ReactNode
  errorMessage?: React.ReactNode
  retryLabel?: string
  onRetry?: () => void
  /** Custom error-state content; defaults to WidgetStatus with errorMessage. */
  errorSlot?: React.ReactNode
  className?: string
  children?: React.ReactNode
}) {
  const { size, state } = React.useContext(WidgetContext)
  const skeletonRows = size === "sm" ? 1 : size === "lg" ? 4 : 3

  return (
    <CardContent data-slot="widget-body" className={className}>
      <CardWell>
        {state === "loading" ? (
          <div className="flex flex-col gap-2 py-0.5" aria-busy="true" aria-label="Loading widget">
            {Array.from({ length: skeletonRows }, (_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3">
                <Skeleton className={cn("h-3.5", idx % 2 === 0 ? "w-2/3" : "w-1/2")} />
                <Skeleton className="h-3.5 w-10" />
              </div>
            ))}
          </div>
        ) : state === "empty" ? (
          emptySlot ?? (
            <WidgetStatus
              tone="neutral"
              message={emptyMessage}
              actionLabel={emptyActionLabel}
              onAction={onEmptyAction}
            />
          )
        ) : state === "error" ? (
          errorSlot ?? (
            <WidgetStatus
              tone="destructive"
              message={errorMessage}
              actionLabel={onRetry ? retryLabel : undefined}
              onAction={onRetry}
            />
          )
        ) : (
          children
        )}
      </CardWell>
    </CardContent>
  )
}

const figureToneClass: Record<Exclude<CardTone, "neutral">, string> = {
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
  attention: "text-attention",
  destructive: "text-destructive",
}

/** Headline tabular mono figure inside a WidgetBody. Default tone is neutral foreground (no accent hue). */
function WidgetFigure({
  value,
  label,
  detail,
  tone,
  className,
}: {
  value: React.ReactNode
  label?: React.ReactNode
  detail?: React.ReactNode
  tone?: Exclude<CardTone, "neutral">
  className?: string
}) {
  return (
    <div data-slot="widget-figure" className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span
          className={cn(
            "type-heading font-mono tabular-nums",
            tone ? figureToneClass[tone] : "text-foreground",
          )}
        >
          {value}
        </span>
        {detail && <span className="type-label text-muted-foreground tabular-nums">{detail}</span>}
      </div>
      {label && <span className="type-label text-muted-foreground">{label}</span>}
    </div>
  )
}

function WidgetFooter({ className, ...props }: React.ComponentProps<typeof CardFooter>) {
  return <CardFooter data-slot="widget-footer" className={cn("justify-between gap-2", className)} {...props} />
}

function WidgetMore({
  count,
  label,
  onClick,
  className,
}: {
  count?: number
  label?: string
  onClick?: () => void
  className?: string
}) {
  const text = label ?? (typeof count === "number" ? `${count} more` : "View all")
  return (
    <Button variant="ghost" size="xs" data-slot="widget-more" onClick={onClick} className={className}>
      {text}
    </Button>
  )
}

export { WidgetBoard, Widget, WidgetHeader, WidgetBody, WidgetFigure, WidgetFooter, WidgetMore, WidgetStatus }
