import * as React from "react"
import { CheckIcon, CopyIcon, Maximize2Icon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

function CopyButton({ text }: { text: () => string }) {
  const [done, setDone] = React.useState(false)
  React.useEffect(() => {
    if (!done) return
    const t = window.setTimeout(() => setDone(false), 1400)
    return () => window.clearTimeout(t)
  }, [done])
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={done ? "Copied" : "Copy the code"}
      title={done ? "Copied" : "Copy"}
      onClick={() => {
        void navigator.clipboard?.writeText(text()).then(() => setDone(true), () => {})
      }}
    >
      {done ? <CheckIcon /> : <CopyIcon />}
    </Button>
  )
}

/** One scroll surface for both fenced code and preformatted tool results. */
export function CodeOutput({ label = "Code", density = "normal", fullText, children, className, ...props }: React.ComponentProps<"pre"> & {
  fullText?: string
  label?: string
  density?: "normal" | "compact"
}) {
  const pre = React.useRef<HTMLPreElement>(null)
  const textStyle = cn("min-w-0 overflow-auto overscroll-contain whitespace-pre rounded-md bg-well px-2.5 py-2 type-identifier text-foreground", density === "compact" ? "type-label" : "type-chrome leading-5", className)
  return (
    <div data-slot="conversation-output" className="group/output relative min-w-0 max-w-full">
      <pre {...props} ref={pre} tabIndex={0} aria-label={label} className={cn(textStyle, "max-h-60")}>{children}</pre>
      <div className="absolute top-1 right-1 flex rounded-sm bg-well opacity-0 group-hover/output:opacity-100 group-focus-within/output:opacity-100 pointer-coarse:opacity-100">
        <CopyButton text={() => fullText ?? pre.current?.textContent ?? ""} />
        <Dialog>
          <DialogTrigger render={<Button type="button" variant="ghost" size="icon-xs" aria-label={`Maximize ${label}`} title="Maximize"><Maximize2Icon /></Button>} />
          <DialogContent width="lg">
            <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
            <DialogBody><div data-slot="conversation-output"><pre tabIndex={0} className={textStyle}>{fullText ?? children}</pre></div></DialogBody>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
