/**
 * A control in the bar. The bar draws most controls as an icon alone, so each one carries its
 * name three ways: an accessible name for a screen reader, a tooltip that opens on hover and on
 * keyboard focus (with the shortcut, when there is one), and a target at least 24px square.
 */
import type { ComponentProps, ReactNode } from "react"
import { BarButton as KitBarButton } from "@/components/ui/bar-button"
import type { Button } from "@/components/ui/button"
import { Icon } from "../sdk"

export function BarButton({
  label,
  tip,
  keys,
  icon,
  on,
  pressed,
  tone,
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
  /** Highlight icon color for live attention/unread indicators without a badge. */
  tone?: "default" | "attention" | "info"
  children?: ReactNode
}) {
  return (
    <KitBarButton
      {...props}
      label={label}
      title={tip}
      shortcut={keys}
      icon={<Icon name={icon} size={14} />}
      on={on}
      pressed={pressed}
      tone={tone}
      className={className}
    >
      {children}
    </KitBarButton>
  )
}
