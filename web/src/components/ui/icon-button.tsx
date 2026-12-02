import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export interface IconButtonProps extends Omit<ComponentProps<typeof Button>, "children" | "size" | "variant" | "aria-label"> {
  label: string
  icon: ReactNode
  shortcut?: string
  size?: "icon-xs" | "icon-sm" | "icon" | "icon-lg"
  variant?: "chrome-icon" | "close" | "bar"
  tooltipSide?: "top" | "bottom" | "left" | "right"
}
export function IconButton({
  label,
  icon,
  shortcut,
  size = "icon-sm",
  variant = "chrome-icon",
  tooltipSide,
  ...props
}: IconButtonProps) {
  return <Tooltip>
    <TooltipTrigger render={<Button {...props} variant={variant} size={size} aria-label={label}>{icon}</Button>} />
    <TooltipContent side={tooltipSide} density="compact"><span>{label}</span>{shortcut && <Kbd size="xs">{shortcut}</Kbd>}</TooltipContent>
  </Tooltip>
}
