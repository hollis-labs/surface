import { ShieldCheckIcon } from "lucide-react"
import * as React from "react"
import { AgentOrb } from "@/components/ui/agent-orb"
import { cn } from "cn"
import "./permission-card.css"

/**
 * A compact request for permission, drawn in place (no overlay): who is asking and about what (sender, project,
 * task, machine), what exactly would be allowed (scope) and for how long (expiry), then an optional message for
 * either decision and a clear Decline and Allow. Nothing is decided by default, and Enter in the message does not
 * decide. This is a presentation: it grants nothing, and the caller records the outcome (PermissionCardOutcome)
 * and keeps whatever is decided. Compose it from the parts below.
 */
function PermissionCard({ className, ...props }: React.ComponentProps<"article">) {
  return (
    <article
      data-slot="permission-card"
      className={cn(
        "@container flex w-full min-w-0 flex-col overflow-hidden wrap-anywhere rounded-xl border border-border-raised bg-card type-body text-card-foreground shadow-surface-popover",
        className,
      )}
      {...props}
    />
  )
}

/** The requester: an orb, its name, what it is asking for in words, and the project, task and machine it is about. */
function PermissionCardSender({
  agent = 2,
  name,
  status,
  details,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  agent?: 1 | 2
  name: string
  /** What it wants, for example "Permission requested". */
  status: string
  /** Project, task and machine, in that order; drawn as one line with separators. */
  details: readonly string[]
}) {
  return (
    <div
      data-slot="permission-card-sender"
      className={cn("flex items-center gap-3 px-4 @sm:px-5.5 pt-5", className)}
      {...props}
    >
      <AgentOrb agent={agent} size={34} />
      <div className="flex min-w-0 flex-col">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <strong className="type-body font-semibold text-foreground">{name}</strong>
          <span data-slot="permission-card-status" className="type-label">
            {status}
          </span>
        </div>
        <span className="type-label leading-5 text-muted-foreground">{details.join(" · ")}</span>
      </div>
    </div>
  )
}

function PermissionCardBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="permission-card-body" className={cn("flex flex-col px-4 @sm:px-5.5 pt-4.5 pb-8", className)} {...props} />
}

function PermissionCardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return <h3 data-slot="permission-card-title" className={cn("type-title text-foreground", className)} {...props} />
}

function PermissionCardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="permission-card-description"
      className={cn("mt-1.5 type-body leading-relaxed text-muted-foreground", className)}
      {...props}
    />
  )
}

/** What would be allowed (`scope`, with an optional `detail` such as a revision) and when it lapses (`expiry`,
 * usually a Badge with a tone and words). */
function PermissionCardScope({
  scope,
  detail,
  expiry,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  scope: string
  detail?: string
  expiry: React.ReactNode
}) {
  return (
    <div
      data-slot="permission-card-scope"
      className={cn("mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md bg-well px-2.5 py-2.5 @xs:px-3.5", className)}
      {...props}
    >
      <ShieldCheckIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <strong className="type-chrome font-semibold text-foreground">{scope}</strong>
      {detail && <span className="type-chrome text-muted-foreground">· {detail}</span>}
      <span className="ms-auto max-w-full [&_[data-slot=badge]]:h-auto [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:whitespace-normal">
        {expiry}
      </span>
    </div>
  )
}

/** The message field and the decisions. `onSubmit` is never called by Enter in the message; the caller's two
 * decision buttons are plain buttons (type="button"). `extra` is a quiet action drawn first (for example Simulate expiry). */
function PermissionCardFooter({ className, children, ...props }: React.ComponentProps<"form">) {
  return (
    <form
      data-slot="permission-card-footer"
      noValidate
      className={cn("flex flex-col gap-3 border-t border-border px-4 @sm:px-5.5 pt-4 pb-5", className)}
      onSubmit={(e) => e.preventDefault()}
      {...props}
    >
      {children}
    </form>
  )
}

function PermissionCardActions({
  extra,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { extra?: React.ReactNode }) {
  return (
    <div
      data-slot="permission-card-actions"
      className={cn("flex flex-wrap items-center justify-end gap-2 [&_button]:h-auto [&_button]:min-h-(--sd-control-height,2rem) [&_button]:max-w-full [&_button]:py-1 [&_button]:whitespace-normal", className)}
      {...props}
    >
      {extra && <div className="me-auto">{extra}</div>}
      {children}
    </div>
  )
}

/**
 * The explicit outcome, replacing the question: what was decided, that it happened in this preview only, and the
 * facts that were decided on (`details`, a label and a value each, including any message). Focus belongs to the
 * caller: it never moves on its own, so a card that is drawn already decided does not take focus or scroll the page.
 * Pass `focusOnMount` when the outcome appears because the person just decided, so the result is announced; the
 * region is named by its heading so that focus is announced with the result.
 * `action` offers a way to start again.
 */
function PermissionCardOutcome({
  icon,
  title,
  note,
  details = [],
  action,
  children,
  focusOnMount = false,
  className,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  icon: React.ReactNode
  title: React.ReactNode
  note: React.ReactNode
  details?: readonly { label: string; value: React.ReactNode }[]
  action?: React.ReactNode
  /** Anything else that belongs to the outcome, drawn after the details (for example a list of answers). */
  children?: React.ReactNode
  /** Move focus here when it appears. Off by default; set it only for an outcome the person just caused. */
  focusOnMount?: boolean
}) {
  const ref = React.useRef<HTMLElement>(null)
  const id = React.useId()
  React.useEffect(() => {
    if (focusOnMount) ref.current?.focus()
  }, [focusOnMount])
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      data-slot="permission-card-outcome"
      className={cn("flex flex-col gap-3 px-4 @sm:px-5.5 pt-4 pb-5 outline-none", className)}
      {...props}
    >
      <h3 id={`${id}-title`} className="flex items-center gap-2 type-title text-foreground [&_svg]:size-4.5">
        {icon}
        {title}
      </h3>
      <p className="type-body text-muted-foreground">{note}</p>
      {details.length > 0 && (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 rounded-md bg-well px-2.5 py-2.5 type-chrome @xs:grid-cols-[auto_minmax(0,1fr)] @xs:gap-y-1.5 @xs:px-3.5">
          {details.map((d) => (
            <React.Fragment key={d.label}>
              <dt className="text-muted-foreground">{d.label}</dt>
              <dd className="mb-1.5 min-w-0 wrap-break-word text-foreground last:mb-0 @xs:mb-0">{d.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {children}
      {action && <div className="flex justify-end [&_button]:h-auto [&_button]:min-h-(--sd-control-height,2rem) [&_button]:max-w-full [&_button]:py-1 [&_button]:whitespace-normal">{action}</div>}
    </section>
  )
}

export {
  PermissionCard,
  PermissionCardActions,
  PermissionCardBody,
  PermissionCardDescription,
  PermissionCardFooter,
  PermissionCardOutcome,
  PermissionCardScope,
  PermissionCardSender,
  PermissionCardTitle,
}
