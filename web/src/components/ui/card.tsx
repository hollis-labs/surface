import * as React from "react"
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

function Card({
  className,
  size = "default",
  tone,
  selected = false,
  ...props
}: React.ComponentProps<"div"> & {
  size?: "default" | "sm"
  /** One state tone edge on the card's left side. Use without a status chip on the same card. */
  tone?: CardTone
  /** Highlights the card's border in --primary when selected. */
  selected?: boolean
}) {
  return (
    <div
      data-slot="card"
      data-size={size}
      data-tone={tone}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "group/card relative flex flex-col gap-(--card-spacing) overflow-hidden rounded-lg bg-card py-(--card-spacing) type-body text-card-foreground ring-1 ring-border [--card-spacing:--spacing(3.5)] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(2.5)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 data-[selected=true]:ring-primary *:[img:first-child]:rounded-t-lg *:[img:last-child]:rounded-b-lg",
        tone && tone !== "neutral" && "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-0.75",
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

/**
 * One borderless tone-stepped inset inside a card (--well), for quoted/run content (code, diff,
 * excerpt) or an exceptional card's state and reason (tone + label). Never holds another well.
 */
function CardWell({
  className,
  tone,
  label,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Exceptional state tone; draws a state dot + label above the reason text. */
  tone?: Exclude<CardTone, "neutral">
  /** Short state label shown beside the dot when tone is set (e.g. "Held for review"). */
  label?: React.ReactNode
}) {
  return (
    <div
      data-slot="card-well"
      data-tone={tone}
      className={cn(
        "flex flex-col gap-1 rounded-md bg-well px-3 py-2.5 type-body text-foreground",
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
      <div className={cn(tone ? "text-muted-foreground" : undefined)}>{children}</div>
    </div>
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
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "mt-auto flex items-center rounded-b-lg border-t bg-muted/50 p-(--card-spacing)",
        className
      )}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
  CardLead,
  CardWell,
}
