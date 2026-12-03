import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "cn"
import { Badge } from "@/components/ui/badge"

export type CardTone = "neutral" | "success" | "warning" | "info" | "attention" | "destructive"

const CARD_TONE_EDGE: Record<CardTone, string> = {
  neutral: "",
  success: "before:bg-success",
  warning: "before:bg-warning",
  info: "before:bg-info",
  attention: "before:bg-attention",
  destructive: "before:bg-destructive",
}

const CARD_LEAD_TONE: Record<CardTone, string> = {
  neutral: "border-border/70 bg-muted text-muted-foreground",
  success: "border-success/30 bg-success/12 text-success",
  warning: "border-warning/30 bg-warning/12 text-warning",
  info: "border-info/30 bg-info/12 text-info",
  attention: "border-attention/30 bg-attention/12 text-attention",
  destructive: "border-destructive/30 bg-destructive/12 text-destructive",
}

const CARD_WELL_TONE_TEXT: Record<Exclude<CardTone, "neutral">, string> = {
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
  attention: "text-attention",
  destructive: "text-destructive",
}

/** A decision pane can dock its card's action row outside the scrolling content. */
const CardFooterTarget = React.createContext<HTMLElement | "sticky" | null>(null)

function Card({
  className,
  size = "default",
  tone,
  selected = false,
  interactive = false,
  ...props
}: React.ComponentProps<"div"> & {
  size?: "default" | "sm"
  /** One state tone edge on the card's left side. Use without a status chip on the same card. */
  tone?: CardTone
  /** Highlights the card's border in --primary when selected. */
  selected?: boolean
  /** Enables hover border lift (--border-raised) and selected fill (--accent) for clickable cards. */
  interactive?: boolean
}) {
  const footerTarget = React.useContext(CardFooterTarget)
  return (
    <div
      data-slot="card"
      data-size={size}
      data-tone={tone}
      data-selected={selected ? "true" : undefined}
      data-interactive={interactive ? "true" : undefined}
      className={cn(
        "group/card relative flex shrink-0 flex-col gap-(--card-spacing) overflow-hidden rounded-lg border border-border bg-card py-(--card-spacing) type-body text-card-foreground [--card-spacing:--spacing(3.5)] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(2.5)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 data-[interactive=true]:transition-colors data-[interactive=true]:hover:border-border-raised data-[selected=true]:border-primary *:[img:first-child]:rounded-t-lg *:[img:last-child]:rounded-b-lg",
        footerTarget === "sticky" && "overflow-clip",
        tone && tone !== "neutral" && "before:pointer-events-none before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full",
        tone && CARD_TONE_EDGE[tone],
        className
      )}
      {...props}
    />
  )
}

/** Control-radius icon tile or avatar lead in a card header. */
function CardLead({
  className,
  tone = "neutral",
  size = "default",
  ...props
}: React.ComponentProps<"div"> & {
  tone?: CardTone
  size?: "sm" | "default"
}) {
  return (
    <div
      data-slot="card-lead"
      data-tone={tone}
      data-size={size}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md border [&_svg]:shrink-0",
        size === "sm" ? "size-6 [&_svg]:size-3.5" : "size-8 [&_svg]:size-4",
        CARD_LEAD_TONE[tone],
        className
      )}
      {...props}
    />
  )
}

const CARD_WELL_EDGE: Record<Exclude<CardTone, "neutral">, string> = {
  success: "before:bg-success",
  warning: "before:bg-warning",
  info: "before:bg-info",
  attention: "before:bg-attention",
  destructive: "before:bg-destructive",
}

/**
 * One borderless tone-stepped inset inside a card (--well), for quoted/run content (code, diff,
 * excerpt) or an exceptional card's state and reason (tone + label). Never holds another well.
 */
function CardWell({
  className,
  tone,
  label,
  edge = false,
  compact = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Exceptional state tone; draws a state dot + label above the reason text. */
  tone?: Exclude<CardTone, "neutral">
  /** Short state label shown beside the dot when tone is set (e.g. "Held for review"). */
  label?: React.ReactNode
  /** Optional 2px tone bar on the well's left edge (used for state callouts in peek panes). */
  edge?: boolean
  /** Tighter padding for dense board cards. */
  compact?: boolean
}) {
  return (
    <div
      data-slot="card-well"
      data-tone={tone}
      className={cn(
        "relative flex flex-col gap-0.5 overflow-hidden rounded-md bg-well type-body text-foreground",
        compact ? "px-2 py-1.5" : "px-3 py-2.5",
        edge && tone && "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-0.5",
        edge && tone && CARD_WELL_EDGE[tone],
        className
      )}
      {...props}
    >
      {tone && label && (
        <div
          data-slot="card-well-label"
          className={cn("flex items-center gap-1.5 type-label", CARD_WELL_TONE_TEXT[tone])}
        >
          <Badge bare size="xs" tone={tone} aria-hidden="true" />
          <span>{label}</span>
        </div>
      )}
      {children && <div className={cn(tone ? "type-label text-muted-foreground" : undefined)}>{children}</div>}
    </div>
  )
}

/**
 * Circular progress indicator for a card lead (06-operations-board / registry-requests):
 * dashed track for planned, progress arc for in-progress (done/total), solid check for complete.
 */
function CardProgressRing({
  state = "in_progress",
  done = 0,
  total = 0,
  label,
  className,
}: {
  state?: "planned" | "in_progress" | "complete"
  done?: number
  total?: number
  label?: string
  className?: string
}) {
  const radius = 6
  const circumference = 2 * Math.PI * radius
  const ratio = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0
  const isComplete = state === "complete" || (state === "in_progress" && total > 0 && done >= total)
  const dashOffset = circumference * (1 - ratio)

  return (
    <span
      data-slot="card-progress-ring"
      data-state={isComplete ? "complete" : state}
      aria-label={label}
      className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)}
    >
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
        {isComplete ? (
          <>
            <circle cx="8" cy="8" r="7" className="fill-foreground" />
            <path
              d="M5 8.2 7.1 10.3 11.2 6"
              fill="none"
              className="stroke-card"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : state === "planned" ? (
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            className="stroke-border-raised"
            strokeWidth="2"
            strokeDasharray="2.4 2.4"
          />
        ) : (
          <>
            <circle cx="8" cy="8" r={radius} fill="none" className="stroke-border-raised" strokeWidth="2" />
            {ratio > 0 && (
              <circle
                cx="8"
                cy="8"
                r={radius}
                fill="none"
                className="stroke-foreground"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 8 8)"
              />
            )}
          </>
        )}
      </svg>
    </span>
  )
}

/**
 * Floating raised action pill anchored bottom-right inside a Card, revealed on hover or
 * focus-within on fine-pointer desktops (06-operations-board / registry-requests).
 */
function CardHoverActions({
  visible = false,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Keep the action strip visible (e.g. while a menu inside it is open or for gallery inspection). */
  visible?: boolean
}) {
  return (
    <div
      data-slot="card-hover-actions"
      data-visible={visible ? "true" : undefined}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "absolute right-2 bottom-1.5 z-10 hidden items-center gap-0.5 rounded-md border border-border-raised bg-popover p-0.5 shadow-surface-popover [@media(hover:hover)]:group-hover/card:flex [@media(hover:hover)]:group-focus-within/card:flex data-[visible=true]:flex",
        className,
      )}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-lg px-(--card-spacing) has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-(--card-spacing)",
        className
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "type-title group-data-[density=inline]/card:type-chrome",
        className
      )}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("type-body text-muted-foreground", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-(--card-spacing)", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  const target = React.useContext(CardFooterTarget)
  const footer = (
    <div
      data-slot="card-footer"
      className={cn(
        "mt-auto flex items-center rounded-b-lg border-t p-(--card-spacing)",
        target === "sticky" && "sticky bottom-0 z-10 bg-card",
        target && target !== "sticky" && "w-full rounded-none bg-card [--card-spacing:--spacing(3.5)]",
        className
      )}
      {...props}
    />
  )
  return target && target !== "sticky" ? createPortal(footer, target) : footer
}

export {
  Card,
  CardFooterTarget,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
  CardLead,
  CardWell,
  CardProgressRing,
  CardHoverActions,
}
