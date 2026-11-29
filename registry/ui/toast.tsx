import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { XIcon } from "lucide-react"
/** Renderer only: the host's existing notification engine owns timing and announcements. */
export function Toast({ tone = "neutral", title, description, action, onDismiss }: {
  tone?: "neutral" | "success" | "warning" | "info" | "attention" | "destructive"
  title: ReactNode
  description?: ReactNode
  action?: { label: string; onSelect: () => void; disabled?: boolean }
  onDismiss?: () => void
}) {
  return <div data-slot="toast" data-tone={tone} className="flex min-w-0 items-start gap-3 rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-surface-popover data-[tone=destructive]:border-destructive data-[tone=warning]:border-warning data-[tone=success]:border-success data-[tone=attention]:border-attention data-[tone=info]:border-info">
    <div className="min-w-0 flex-1"><div className="type-chrome wrap-break-word">{title}</div>{description && <div className="type-body text-muted-foreground wrap-break-word">{description}</div>}</div>
    {action && <Button size="xs" variant="outline" onClick={action.onSelect} disabled={action.disabled}>{action.label}</Button>}
    {onDismiss && <IconButton label="Dismiss notification" variant="close" size="icon-xs" icon={<XIcon />} onClick={onDismiss} />}
  </div>
}
