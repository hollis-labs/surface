import * as React from "react"
import { CheckIcon, FileDiffIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

/**
 * One message turn (01-agent-chat design):
 * Both the owner's turn and the agent's stay left-aligned on the same axis.
 * - Owner turn (`from="user"`): set apart by one tone step (`bg-muted`) and a crisp 1px
 *   `--primary` left edge, never a right-aligned speech bubble.
 * - Assistant turn (`from="assistant"`): bare text on `--background` (`variant="flat"`, default
 *   for full conversation windows) or a quiet bordered card (`variant="card"`, for narrow panels).
 * - `MessageHeader`, `ReceiptRow`, `StreamStub`, and `MessageNotice` compose the full chat stream.
 */
function Message({
  className,
  from,
  variant = "card",
  ...props
}: React.ComponentProps<"div"> & { from: "user" | "assistant"; variant?: "card" | "flat" }) {
  return (
    <div
      data-slot="message"
      data-from={from}
      data-variant={variant}
      data-frame={from === "assistant" ? variant : "owner"}
      className={cn("group/message flex w-full min-w-0 justify-start", className)}
      {...props}
    />
  )
}

function MessageHeader({
  who,
  time,
  actions,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  who: React.ReactNode
  time?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div
      data-slot="message-header"
      className={cn("flex min-w-0 items-baseline gap-2 type-label text-muted-foreground", className)}
      {...props}
    >
      <span className="font-medium text-foreground">{who}</span>
      {time && <span className="tabular-nums">{time}</span>}
      {children}
      {actions && <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  )
}

function MessageContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn(
        "flex min-w-0 max-w-full flex-col gap-1.5 overflow-hidden type-body wrap-anywhere text-foreground [&_p]:max-w-reading [&_[data-slot=markdown]>:is(ul,ol,blockquote)]:max-w-reading",
        "group-data-[from=assistant]/message:w-full",
        "group-data-[frame=card]/message:rounded-lg group-data-[frame=card]/message:border group-data-[frame=card]/message:border-border group-data-[frame=card]/message:bg-card group-data-[frame=card]/message:px-3.5 group-data-[frame=card]/message:py-2.5",
        "group-data-[from=user]/message:gap-message-owner group-data-[from=user]/message:w-full group-data-[from=user]/message:max-w-[calc(72ch+24px)] group-data-[from=user]/message:rounded-md group-data-[from=user]/message:border-l group-data-[from=user]/message:border-l-primary group-data-[from=user]/message:bg-muted group-data-[from=user]/message:px-3 group-data-[from=user]/message:pt-2 group-data-[from=user]/message:pb-2.5 group-data-[from=user]/message:whitespace-pre-wrap",
        className,
      )}
      {...props}
    />
  )
}

/**
 * One-line receipt in a conversation stream after a completed interaction
 * (01-agent-chat / registry-requests: "✓ Answered · Message style · View").
 */
function ReceiptRow({
  label = "Answered",
  subject,
  actionLabel = "View",
  onAction,
  icon,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  label?: React.ReactNode
  subject: React.ReactNode
  actionLabel?: string
  onAction?: () => void
  icon?: React.ReactNode
}) {
  return (
    <div
      data-slot="receipt-row"
      className={cn("flex min-h-6 min-w-0 items-center gap-1.5 type-label text-muted-foreground", className)}
      {...props}
    >
      <span className="inline-flex shrink-0 items-center text-success [&_svg]:size-3.5" aria-hidden="true">
        {icon ?? <CheckIcon />}
      </span>
      <span>{label}</span>
      <span aria-hidden="true">·</span>
      <span className="min-w-0 truncate text-foreground">{subject}</span>
      {onAction && (
        <>
          <span aria-hidden="true">·</span>
          <Button type="button" variant="link" size="xs" onClick={onAction}>
            {actionLabel}
          </Button>
        </>
      )}
    </div>
  )
}

/**
 * Compact one-line stream stub for artifacts too large for the chat stream
 * (01-agent-chat / registry-requests: diffs, plans, logs).
 */
function StreamStub({
  icon,
  title,
  facts,
  meta,
  status = "ready",
  actionLabel = "Open",
  onOpen,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  icon?: React.ReactNode
  title: React.ReactNode
  /** Inline facts beside the title (e.g. "+41 -12"). */
  facts?: React.ReactNode
  /** Secondary line beneath the title (e.g. file list or summary). */
  meta?: React.ReactNode
  status?: "ready" | "working" | "failed"
  actionLabel?: string
  onOpen?: () => void
}) {
  return (
    <div
      data-slot="stream-stub"
      data-status={status}
      className={cn(
        "flex min-h-10.5 min-w-0 items-center gap-2.5 rounded-lg border bg-card py-1.5 pr-2 pl-2.5",
        status === "failed" ? "border-destructive/40" : "border-border",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "flex shrink-0 items-center justify-center [&_svg]:size-4",
          status === "failed" ? "text-destructive" : "text-muted-foreground",
        )}
        aria-hidden="true"
      >
        {status === "working" ? <Spinner className="size-3.5" /> : (icon ?? <FileDiffIcon />)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 type-chrome text-foreground">
          <span className="truncate font-medium">{title}</span>
          {facts && <span className="shrink-0 type-label tabular-nums">{facts}</span>}
        </div>
        {meta && <div className="truncate type-label text-muted-foreground">{meta}</div>}
      </div>
      {onOpen && (
        <Button type="button" variant="outline" size="sm" onClick={onOpen}>
          {actionLabel}
        </Button>
      )}
    </div>
  )
}

function MessageNotice({ className, tone = "quiet", ...props }: React.ComponentProps<"p"> & { tone?: "quiet" | "error" }) {
  return (
    <p
      data-slot="message-notice"
      data-tone={tone}
      className={cn("type-label", tone === "error" ? "text-destructive" : "text-muted-foreground", className)}
      {...props}
    />
  )
}

export { Message, MessageHeader, MessageContent, MessageNotice, ReceiptRow, StreamStub }
