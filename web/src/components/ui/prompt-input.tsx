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

/**
 * A reference the composer recognised in its text: the characters [start, end) are drawn as a chip
 * behind the text (tinted and edged in the reference's kind family). The text itself is never
 * changed: what is typed, pasted and sent stays exactly what is in the textarea.
 */
interface PromptInputMark {
  start: number
  end: number
  /** The reference's kind family (cite-chip): its colour where the palette states kind roles. */
  family?: "ref" | "task" | "forge" | "file" | "knowledge" | "agent"
}

/** The textarea's text-layout properties, copied to the mirror so its text wraps exactly the same. */
const MIRRORED = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontVariant",
  "fontFeatureSettings",
  "fontKerning",
  "letterSpacing",
  "wordSpacing",
  "lineHeight",
  "textTransform",
  "textIndent",
  "tabSize",
  "direction",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
] as const

/**
 * The marks behind a textarea: a copy of its text, transparent, laid over the same box with the
 * same type, so each mark sits under its characters. It follows the textarea's size and scroll.
 * It takes no pointer and is hidden from assistive technology (the caller says what is
 * recognised in words).
 */
function PromptInputMarks({
  text,
  marks,
  textarea,
}: {
  text: string
  marks: readonly PromptInputMark[]
  textarea: HTMLTextAreaElement | null
}) {
  const mirror = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const ta = textarea
    const el = mirror.current
    if (!ta || !el) return
    const sync = () => {
      const cs = getComputedStyle(ta)
      for (const k of MIRRORED) el.style[k] = cs[k]
      el.style.borderStyle = "solid"
      el.style.borderColor = "transparent"
      el.style.boxSizing = "border-box"
      // A scrollbar narrows the textarea's text: the mirror leaves the same room.
      const bars = ta.offsetWidth - ta.clientWidth - Number.parseFloat(cs.borderLeftWidth) - Number.parseFloat(cs.borderRightWidth)
      el.style.paddingRight = `${Number.parseFloat(cs.paddingRight) + Math.max(0, bars)}px`
      // The textarea's box to the fraction of a pixel, in its positioned parent's padding box.
      const box = ta.getBoundingClientRect()
      const parent = (el.offsetParent as HTMLElement | null) ?? ta.parentElement
      const at = parent?.getBoundingClientRect()
      el.style.top = `${box.top - (at?.top ?? 0) - (parent?.clientTop ?? 0)}px`
      el.style.left = `${box.left - (at?.left ?? 0) - (parent?.clientLeft ?? 0)}px`
      el.style.width = `${box.width}px`
      el.style.height = `${box.height}px`
      el.scrollTop = ta.scrollTop
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(ta)
    const onScroll = () => {
      el.scrollTop = ta.scrollTop
    }
    ta.addEventListener("scroll", onScroll)
    return () => {
      ro.disconnect()
      ta.removeEventListener("scroll", onScroll)
    }
  }, [textarea])
  // Each render (new text) can change the scroll height; keep the mirror's scroll in step.
  React.useLayoutEffect(() => {
    if (mirror.current && textarea) mirror.current.scrollTop = textarea.scrollTop
  })
  const parts: React.ReactNode[] = []
  let at = 0
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    if (m.start < at || m.end <= m.start || m.end > text.length) continue
    if (m.start > at) parts.push(text.slice(at, m.start))
    parts.push(
      <mark
        key={`${m.start}:${m.end}`}
        data-slot="prompt-input-mark"
        data-cite-family={m.family}
        className="rounded-sm bg-cite-tint-strong text-transparent ring-1 ring-cite-edge-strong box-decoration-clone"
      >
        {text.slice(m.start, m.end)}
      </mark>,
    )
    at = m.end
  }
  parts.push(text.slice(at))
  return (
    <div
      ref={mirror}
      aria-hidden="true"
      data-slot="prompt-input-marks"
      className="pointer-events-none absolute overflow-hidden whitespace-pre-wrap break-words text-transparent"
    >
      {parts}
      {/* A final newline still takes a line, as it does in the textarea. */}
      {"\u200b"}
    </div>
  )
}

function PromptInputTextarea({
  className,
  onKeyDown,
  marks,
  ref,
  ...props
}: React.ComponentProps<typeof InputGroupTextarea> & {
  /** Recognised references drawn as chips behind the text (the text is unchanged). */
  marks?: readonly PromptInputMark[]
}) {
  // The element itself (not a ref): the marks measure it once it is there.
  const [own, setOwn] = React.useState<HTMLTextAreaElement | null>(null)
  const setRef = React.useCallback(
    (el: HTMLTextAreaElement | null) => {
      setOwn(el)
      if (typeof ref === "function") ref(el)
      else if (ref) (ref as React.RefObject<HTMLTextAreaElement | null>).current = el
    },
    [ref],
  )
  const textarea = (
    <InputGroupTextarea
      ref={setRef}
      data-prompt-input-textarea=""
      className={cn(
        "field-sizing-content max-h-40 min-h-6.5 px-0 py-0.5 leading-snug group-has-[>[data-align=block-end]]/input-group:min-h-8 group-has-[>[data-align=block-end]]/input-group:px-2.5 group-has-[>[data-align=block-end]]/input-group:pt-2 group-has-[>[data-align=block-end]]/input-group:pb-0",
        marks && "relative",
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
  if (!marks) return textarea
  return (
    <>
      <PromptInputMarks text={String(props.value ?? "")} marks={marks} textarea={own} />
      {textarea}
    </>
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

export { PromptInput, PromptInputTextarea, PromptInputFooter, PromptInputSubmit, type PromptInputMark }
