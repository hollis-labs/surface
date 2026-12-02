import * as React from "react"
import { CornerDownLeftIcon, Loader2Icon, SquareIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group"

/**
 * Single-bordered composer (01-agent-chat baseline): one bordered container (--input / --control)
 * whose focus is a thin --focus-line on its own edge. Submit uses the return icon inside the
 * composer (with an optional queue count badge when messages queue behind active work), or a
 * stop button while streaming with an empty draft.
 */
function PromptInput({ className, children, ...props }: React.ComponentProps<"form">) {
  return (
    <form data-slot="prompt-input" className={cn("w-full", className)} {...props}>
      <InputGroup className="h-auto items-end gap-1.5 px-2.5 py-1.5 has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-end]]:items-stretch has-[>[data-align=block-end]]:px-0 has-[>[data-align=block-end]]:py-0 has-[>[data-align=block-start]]:flex-col has-[>[data-align=block-start]]:items-stretch has-[>[data-align=block-start]]:px-0 has-[>[data-align=block-start]]:py-0">
        {children}
      </InputGroup>
    </form>
  )
}

function PromptInputTextarea({ className, onKeyDown, ...props }: React.ComponentProps<typeof InputGroupTextarea>) {
  return (
    <InputGroupTextarea
      data-prompt-input-textarea=""
      className={cn(
        "field-sizing-content max-h-40 min-h-6.5 px-0 py-0.5 leading-snug group-has-[>[data-align=block-end]]/input-group:min-h-8 group-has-[>[data-align=block-end]]/input-group:px-2.5 group-has-[>[data-align=block-end]]/input-group:pt-2 group-has-[>[data-align=block-end]]/input-group:pb-0",
        className,
      )}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.defaultPrevented) return
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.currentTarget.form?.requestSubmit()
        }
      }}
      {...props}
    />
  )
}

function PromptInputFooter({ className, ...props }: React.ComponentProps<typeof InputGroupAddon>) {
  return (
    <InputGroupAddon
      align="block-end"
      className={cn("justify-between gap-1.5 px-2 pt-0.5 pb-1.5", className)}
      {...props}
    />
  )
}

function PromptInputSubmit({
  status = "ready",
  onStop,
  queueCount = 0,
  size,
  className,
  disabled,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "type" | "children"> & {
  status?: "ready" | "sending" | "streaming"
  onStop?: () => void
  /** Number of messages queued behind the active run; renders as a compact badge on the return icon. */
  queueCount?: number
}) {
  const streaming = status === "streaming"
  const sending = status === "sending"
  const showQueue = !streaming && !sending && queueCount > 0
  return (
    <Button
      data-slot="prompt-input-submit"
      variant={streaming ? "destructive" : "default"}
      size={size ?? "icon-xs"}
      className={cn("relative shrink-0", className)}
      aria-label={
        sending
          ? "Sending message"
          : streaming
            ? "Stop"
            : showQueue
              ? `Queue message (${queueCount} queued)`
              : "Send"
      }
      {...props}
      disabled={disabled || sending}
      aria-busy={sending || undefined}
      type={streaming || sending ? "button" : "submit"}
      onClick={streaming ? onStop : props.onClick}
    >
      {sending ? (
        <Loader2Icon className="animate-spin motion-reduce:animate-none" />
      ) : streaming ? (
        <SquareIcon className="fill-current" />
      ) : (
        <CornerDownLeftIcon />
      )}
      {showQueue && (
        <span
          data-slot="prompt-input-queue-badge"
          className="pointer-events-none absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-attention px-1 type-meta font-semibold text-primary-fill-foreground tabular-nums"
        >
          {queueCount}
        </span>
      )}
    </Button>
  )
}

export { PromptInput, PromptInputTextarea, PromptInputFooter, PromptInputSubmit }
