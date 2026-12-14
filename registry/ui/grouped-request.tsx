import { CheckIcon, FileTextIcon, HelpCircleIcon } from "lucide-react"
import * as React from "react"
import { cn } from "cn"
import { PermissionCard } from "@/components/ui/permission-card"

/**
 * One request from one agent that asks several related questions together (three or four, each with two or three
 * choices), answered in one response. A single simple question is not a card: it stays a plain message that the
 * person answers in the ordinary composer. This is a presentation: it sends nothing, the caller holds the answers
 * and the draft, and records what was sent. It is drawn in place (no overlay) and reuses the permission card's
 * shell, sender, message footer and outcome, which are exported from permission-card.
 */
function GroupedRequest({ className, ...props }: React.ComponentProps<typeof PermissionCard>) {
  return <PermissionCard data-slot="grouped-request" className={className} {...props} />
}

/** Where the questions come from and what answering them can change: a quiet two-row strip. */
function GroupedRequestSource({
  source,
  detail,
  scope,
  className,
  ...props
}: Omit<React.ComponentProps<"dl">, "children"> & { source: string; detail?: string; scope: string }) {
  return (
    <dl
      data-slot="grouped-request-source"
      className={cn(
        "grid grid-cols-1 items-baseline gap-x-4 gap-y-1 rounded-md bg-well px-2.5 py-2.5 type-chrome @xs:grid-cols-[auto_minmax(0,1fr)] @xs:gap-y-1.5 @xs:px-3.5",
        className,
      )}
      {...props}
    >
      <dt className="text-muted-foreground">Source</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-2 text-foreground">
        <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <strong className="font-semibold">{source}</strong>
        {detail && <span className="text-muted-foreground">· {detail}</span>}
      </dd>
      <dt className="text-muted-foreground">Scope</dt>
      <dd className="min-w-0 text-foreground">{scope}</dd>
    </dl>
  )
}

/** How far along the draft is: one tick per question (filled where the recommendation is chosen), and the count in words. */
function GroupedRequestProgress({
  recommended,
  compact = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  /** One entry per question (its id and whether the recommended choice is selected). */
  recommended: readonly { id: string; on: boolean }[]
  /** On small cards, keep the count and leave the decorative ticks out. */
  compact?: boolean
  /** The words beside the ticks, for example "3 questions · 2 of 3 recommended". */
  children: React.ReactNode
}) {
  return (
    <div
      data-slot="grouped-request-progress"
      className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1", className)}
      {...props}
    >
      <span aria-hidden className={cn("shrink-0 items-center gap-1", compact ? "hidden @min-[23rem]:flex" : "flex")}>
        {recommended.map((q) => (
          <span key={q.id} className={cn("h-1 w-5 rounded-full", q.on ? "bg-primary" : "bg-border-raised")} />
        ))}
      </span>
      <span className="min-w-0 type-label text-muted-foreground">{children}</span>
    </div>
  )
}

interface GroupedRequestChoice {
  id: string
  label: string
}

/**
 * One question with its choices, as a radio group (arrow keys move within it, one tab stop). The recommended choice
 * keeps its mark even when another is chosen; the question mark opens the reason beside it, in place.
 */
function GroupedRequestQuestion({
  name,
  question,
  choices,
  recommended,
  reason,
  compact = false,
  value,
  onValueChange,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children" | "onChange"> & {
  /** Groups the radios; unique among the card's questions. */
  name: string
  question: string
  choices: readonly GroupedRequestChoice[]
  /** The id of the recommended choice. */
  recommended: string
  /** A short reason for the recommendation. */
  reason: string
  /** Keep two choices with their full recommendation mark together in narrow columns. */
  compact?: boolean
  value: string
  onValueChange: (id: string) => void
}) {
  const uid = React.useId()
  const [open, setOpen] = React.useState(false)
  const why = React.useRef<HTMLButtonElement>(null)
  const rec = choices.find((c) => c.id === recommended)
  return (
    <div
      data-slot="grouped-request-question"
      className={cn("flex min-w-0 flex-col gap-2", className)}
      onKeyDown={(e) => {
        // Escape closes an open reason and puts focus on its question mark; it never changes the answer.
        if (e.key === "Escape" && open) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
          why.current?.focus()
        }
      }}
      {...props}
    >
      <div className="flex items-start justify-between gap-2">
        <div id={`${uid}-q`} className="type-body font-semibold text-foreground">
          {question}
        </div>
        <button
          ref={why}
          type="button"
          data-slot="grouped-request-why"
          aria-expanded={open}
          aria-controls={`${uid}-why`}
          aria-label={`Why ${rec?.label ?? "this"} is recommended`}
          onClick={() => setOpen((v) => !v)}
          className="-my-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-transparent text-muted-foreground outline-none hover:text-foreground aria-expanded:text-foreground"
        >
          <HelpCircleIcon aria-hidden className="size-4" />
        </button>
      </div>
      {open && (
        <p id={`${uid}-why`} className="type-label leading-5 text-muted-foreground">
          <strong className="font-semibold text-foreground">Recommended: {rec?.label}.</strong> {reason}
        </p>
      )}
      <div role="radiogroup" aria-labelledby={`${uid}-q`} className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <label
            key={c.id}
            data-slot="grouped-request-choice"
            className={cn(
              "flex max-w-full cursor-pointer flex-wrap items-center gap-y-0.5 rounded-lg border border-border-raised py-1.5 type-chrome text-foreground transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary/8",
              compact ? "gap-x-1.5 px-1.5 @sm:gap-x-2 @sm:px-3" : "gap-x-2 px-3",
            )}
          >
            <input
              type="radio"
              name={`${uid}-${name}`}
              value={c.id}
              checked={value === c.id}
              onChange={() => onValueChange(c.id)}
              className="grid size-4 shrink-0 cursor-pointer appearance-none place-content-center rounded-full border border-muted-foreground bg-control outline-none before:size-2 before:scale-0 before:rounded-full before:bg-primary before:transition-transform checked:border-primary checked:before:scale-100"
            />
            {c.label}
            {c.id === recommended && (
              <span data-slot="grouped-request-rec" className="inline-flex items-center gap-1 type-label text-primary">
                <CheckIcon aria-hidden className="size-3.5" />
                Recommended
              </span>
            )}
          </label>
        ))}
      </div>
    </div>
  )
}

/** What will be sent, as question and answer rows (and the message), for the review before sending. */
function GroupedRequestReview({
  items,
  message,
  to,
  className,
  ...props
}: Omit<React.ComponentProps<"dl">, "children"> & {
  items: readonly { question: string; answer: string; recommended: boolean }[]
  message: string
  /** Who receives it, for the message row's label. */
  to: string
}) {
  return (
    <dl
      data-slot="grouped-request-review"
      className={cn("flex flex-col gap-3 rounded-md bg-well px-2.5 py-3 type-chrome @xs:px-3.5", className)}
      {...props}
    >
      {items.map((it) => (
        <div key={it.question} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground">{it.question}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-2 text-foreground">
            <strong className="font-semibold">{it.answer}</strong>
            {it.recommended && (
              <span data-slot="grouped-request-rec" className="inline-flex items-center gap-1 text-primary">
                <CheckIcon aria-hidden className="size-3.5" />
                Recommended
              </span>
            )}
          </dd>
        </div>
      ))}
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-muted-foreground">Your message to {to}</dt>
        <dd className="min-w-0 wrap-break-word text-foreground">
          {message.trim() ? <span className="whitespace-pre-line">{message.trim()}</span> : "None"}
        </dd>
      </div>
    </dl>
  )
}

export {
  GroupedRequest,
  type GroupedRequestChoice,
  GroupedRequestProgress,
  GroupedRequestQuestion,
  GroupedRequestReview,
  GroupedRequestSource,
}
