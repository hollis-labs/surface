/**
 * A control in the bar. The bar draws most controls as an icon alone, so each one carries its
 * name three ways: an accessible name for a screen reader, a tooltip that opens on hover and on
 * keyboard focus (with the shortcut, when there is one), and a target at least 24px square.
 */
import type { ComponentProps, ReactElement, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Icon } from "../sdk"

/** The look every bar control shares. `on` tints a toggle that is switched on. */
export function barClass(on?: boolean, extra = ""): string {
  return `h-6 min-w-6 gap-1.5 rounded-sm px-1.5 font-mono text-xs ${
    on
      ? "bg-accent text-primary hover:bg-accent hover:text-foreground"
      : "text-muted-foreground hover:bg-accent hover:text-foreground"
  } ${extra}`
}

/** The tooltip a bar control opens: its name, and its shortcut when it has one. */
export function BarTip({ label, keys, children }: { label: string; keys?: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={350} render={children} />
      <TooltipContent side="bottom" sideOffset={6} className="rounded-sm px-2 py-1 font-mono">
        <span>{label}</span>
        {keys && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

export function BarButton({
  label,
  tip,
  keys,
  icon,
  on,
  pressed,
  className = "",
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "className"> & {
  className?: string
  /** The accessible name: what the control is, and its state when that is not drawn in words. */
  label: string
  /** The tooltip's words when they should be shorter than the accessible name. */
  tip?: string
  keys?: string
  icon: string
  /** Tinted: a toggle that is on, or the control for what is in front. */
  on?: boolean
  /** For a toggle: aria-pressed. Leave unset for a plain action. */
  pressed?: boolean
  children?: ReactNode
}) {
  return (
    <BarTip label={tip ?? label} keys={keys}>
      <Button
        variant="ghost"
        size="xs"
        className={barClass(on, className)}
        aria-label={label}
        aria-pressed={pressed}
        data-bar-on={on || undefined}
        {...props}
      >
        <Icon name={icon} size={14} />
        {children}
      </Button>
    </BarTip>
  )
}
