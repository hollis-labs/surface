import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export interface BarButtonProps extends Omit<ComponentProps<typeof Button>, "children" | "variant" | "aria-label"> {
  label: string
  icon: ReactNode
  shortcut?: string
  on?: boolean
  pressed?: boolean
  /** Highlight icon color for live attention/unread indicators without adding a badge. */
  tone?: "default" | "attention" | "info"
  children?: ReactNode
}
export function BarButton({
  label,
  icon,
  shortcut,
  on,
  pressed,
  tone = "default",
  children,
  size = "xs",
  ...props
}: BarButtonProps) {
  const iconTone = tone === "attention" ? "text-attention" : tone === "info" ? "text-info" : undefined
  return <Tooltip>
    <TooltipTrigger
      render={
        <Button
          {...props}
          variant="bar"
          size={size}
          data-on={on || undefined}
          data-tone={tone !== "default" ? tone : undefined}
          aria-pressed={pressed}
          aria-label={label}
        >
          {iconTone ? <span className={`inline-flex items-center ${iconTone}`}>{icon}</span> : icon}
          {children}
        </Button>
      }
    />
    <TooltipContent density="compact" side="bottom"><span>{label}</span>{shortcut && <Kbd size="xs">{shortcut}</Kbd>}</TooltipContent>
  </Tooltip>
}
