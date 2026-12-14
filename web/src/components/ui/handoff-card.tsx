import { ArrowRightLeftIcon, EllipsisIcon } from "lucide-react"
import * as React from "react"
import { AgentOrb } from "@/components/ui/agent-orb"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Identifier } from "@/components/ui/identifier"
import { cn } from "cn"
import "./handoff-card.css"

/**
 * A handoff: one agent passing a task to another, as a card. Compose it from its parts:
 * HandoffCardHeader (kind and task id), HandoffCardVisual (the two agents and the wave between them),
 * HandoffCardBody with HandoffCardTitle, HandoffCardDescription and HandoffCardReferences (CiteChip
 * `appearance="reference"`), an optional HandoffCardDetail for a denser checklist or status, and
 * HandoffCardActions (one primary Button `size="control"`, a quiet one, HandoffCardOverflow for the rest).
 * The card is a container, so the visual scales with it; its colours come from the theme.
 */
function HandoffCard({ className, ...props }: React.ComponentProps<"article">) {
  return (
    <article
      data-slot="handoff-card"
      className={cn(
        "@container flex min-w-0 flex-col overflow-hidden wrap-anywhere rounded-lg border border-border bg-card type-body text-card-foreground",
        className,
      )}
      {...props}
    />
  )
}

/** The kind of handoff and, at the end, its task id. */
function HandoffCardHeader({
  icon,
  taskId,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"header">, "children"> & {
  icon?: React.ReactNode
  taskId?: string
  /** The kind, for example "Agent handoff". */
  children: React.ReactNode
}) {
  return (
    <header
      data-slot="handoff-card-header"
      className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-(--sd-inset,1.25rem) py-3 type-label", className)}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-2.5 font-semibold tracking-wider text-muted-foreground uppercase">
        {icon ?? <ArrowRightLeftIcon aria-hidden className="size-4 shrink-0 text-primary" />}
        <span className="min-w-0">{children}</span>
      </span>
      {taskId && (
        <span className="max-w-full min-w-0 text-muted-foreground">
          <Identifier>{taskId}</Identifier>
        </span>
      )}
    </header>
  )
}

/** Two orbs and the strands of work between them. Strand paths are a fixed pattern: the same drawing at every
 * size, stretched to the card. The agents' names are drawn beside the orbs; the whole is one labelled image. */
function HandoffCardVisual({
  from,
  to,
  animated = false,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  from: string
  to: string
  /** A slow halo on the orbs. Off by default; never runs when the person prefers reduced motion. */
  animated?: boolean
}) {
  const id = React.useId().replace(/:/g, "")
  const curve = (i: number) => {
    const z = (i - 14) / 14
    return `M 0 54 C 95 ${54 + z * 41},120 ${13 + z * 31},222 ${48 + z * 13} S 349 ${95 - z * 45},435 ${53 - z * 16} S 567 ${24 + z * 50},650 54`
  }
  return (
    <div
      data-slot="handoff-card-visual"
      data-animated={animated ? "true" : undefined}
      role="img"
      aria-label={`Handoff from ${from} to ${to}`}
      className={className}
      {...props}
    >
      <svg
        data-slot="handoff-card-wave"
        aria-hidden="true"
        viewBox="0 0 650 112"
        preserveAspectRatio="none"
        width="100%"
        height="100%"
      >
        <defs>
          <linearGradient id={`wave-${id}`}>
            <stop className="wave-from" />
            <stop className="wave-via" offset=".5" />
            <stop className="wave-to" offset="1" />
          </linearGradient>
        </defs>
        <g fill="none" stroke={`url(#wave-${id})`}>
          {Array.from({ length: 29 }, (_, i) => (
            <path key={i} d={curve(i)} opacity={i % 7 === 0 ? 0.92 : 0.43} strokeWidth={i % 7 === 0 ? 1.25 : 0.65} />
          ))}
        </g>
        {Array.from({ length: 74 }, (_, i) => (
          <circle
            key={`dot-${i}`}
            cx={(i * 89) % 642}
            cy={10 + ((i * i * 37) % 90)}
            r={0.4 + (i % 4) * 0.3}
            className="wave-dot"
            data-agent={i % 3 ? "1" : "2"}
            opacity={0.2 + (i % 5) * 0.13}
          />
        ))}
      </svg>
      <div data-slot="handoff-card-agent">
        <AgentOrb agent={1} glow />
        <span className="type-label font-semibold text-foreground">{from}</span>
      </div>
      <div data-slot="handoff-card-agent">
        <AgentOrb agent={2} glow />
        <span className="type-label font-semibold text-foreground">{to}</span>
      </div>
    </div>
  )
}

function HandoffCardBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="handoff-card-body"
      className={cn("flex flex-col p-(--sd-inset,1.25rem)", className)}
      {...props}
    />
  )
}

function HandoffCardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return (
    <h3 data-slot="handoff-card-title" className={cn("type-title text-foreground", className)} {...props} />
  )
}

function HandoffCardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="handoff-card-description"
      className={cn("mt-[7px] type-body leading-relaxed text-(--sd-body-ink)", className)}
      {...props}
    />
  )
}

/** The task's attachments: CiteChip `appearance="reference"` with the source's icon. */
function HandoffCardReferences({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="handoff-card-references"
      className={cn("mt-3.5 flex flex-wrap gap-3", className)}
      {...props}
    />
  )
}

/** A denser view of the task (a checklist, its status), shown on demand. Render it only while it is open. */
function HandoffCardDetail({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="handoff-card-detail"
      className={cn("flex flex-col gap-3 border-t border-border px-(--sd-inset,1.25rem) py-3", className)}
      {...props}
    />
  )
}

/** The actions: one primary, a quiet one, and HandoffCardOverflow, which sits at the end. */
function HandoffCardActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="handoff-card-actions"
      className={cn(
        "flex flex-wrap items-center gap-3 border-t border-border px-(--sd-inset,1.25rem) py-3 [&_[data-slot=badge]]:h-auto [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:whitespace-normal [&_button]:h-auto [&_button]:min-h-(--sd-control-height,2rem) [&_button]:max-w-full [&_button]:py-1 [&_button]:whitespace-normal",
        className,
      )}
      {...props}
    />
  )
}

/**
 * The rest of the card's actions, in a menu. Put DropdownMenuItem (and its checkbox items) in `children`. Keys
 * move through the list, Escape closes it and focus returns to the button. A preview boundary passes
 * `container` so the menu is drawn in the boundary's palette.
 */
function HandoffCardOverflow({
  label = "More actions",
  container,
  children,
}: {
  label?: string
  container?: React.ComponentProps<typeof DropdownMenuContent>["container"]
  children: React.ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="chrome-icon" size="icon-control" className="ms-auto" aria-label={label}>
            <EllipsisIcon />
          </Button>
        }
      />
      <DropdownMenuContent align="end" container={container}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A bounded, local review before a handoff goes ahead: a form inside the card with a title, what is included
 * (`summary`), any fields in `children` (for example one optional message or a list to choose from), an optional
 * `extra` action and an explicit Cancel and Confirm.
 * Nothing happens until Confirm: Enter in a text field does not submit. Escape and Cancel call `onCancel`;
 * the caller keeps its draft and returns focus to the control that opened the review. Focus the first field
 * with `autoFocus` on it. It draws nothing outside the card.
 */
function HandoffCardReview({
  title,
  summary,
  onCancel,
  onConfirm,
  cancelLabel = "Cancel",
  confirmLabel = "Confirm handoff",
  confirmIcon,
  confirmDisabled = false,
  extra,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"form">, "title" | "onSubmit"> & {
  title: React.ReactNode
  summary?: React.ReactNode
  onCancel: () => void
  onConfirm: () => void
  cancelLabel?: string
  confirmLabel?: string
  confirmIcon?: React.ReactNode
  /** Confirm stays off until the caller has what it needs (for example a chosen note). */
  confirmDisabled?: boolean
  /** An action that belongs to the form but is neither Cancel nor Confirm (for example Remove link); drawn first. */
  extra?: React.ReactNode
}) {
  const id = React.useId()
  return (
    <form
      data-slot="handoff-card-review"
      aria-labelledby={`${id}-title`}
      noValidate
      className={cn("flex flex-col gap-3 border-t border-border px-(--sd-inset,1.25rem) py-3", className)}
      onSubmit={(e) => {
        e.preventDefault()
        onConfirm()
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
      }}
      {...props}
    >
      <h4 id={`${id}-title`} className="type-chrome font-semibold text-foreground">
        {title}
      </h4>
      {summary}
      {children}
      <div className="flex flex-wrap items-center justify-end gap-2 [&_button]:h-auto [&_button]:min-h-(--sd-control-height,2rem) [&_button]:max-w-full [&_button]:py-1 [&_button]:whitespace-normal">
        {extra && <div className="me-auto">{extra}</div>}
        <Button type="button" variant="ghost" size="control" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button type="submit" size="control" disabled={confirmDisabled}>
          {confirmIcon}
          {confirmLabel}
        </Button>
      </div>
    </form>
  )
}

export {
  HandoffCard,
  HandoffCardActions,
  HandoffCardBody,
  HandoffCardDescription,
  HandoffCardDetail,
  HandoffCardHeader,
  HandoffCardOverflow,
  HandoffCardReferences,
  HandoffCardReview,
  HandoffCardTitle,
  HandoffCardVisual,
}
