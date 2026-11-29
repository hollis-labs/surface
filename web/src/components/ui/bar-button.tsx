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
  children?: ReactNode
}
export function BarButton({ label, icon, shortcut, on, pressed, children, size = "xs", ...props }: BarButtonProps) {
  return <Tooltip>
    <TooltipTrigger render={<Button {...props} variant="bar" size={size} data-on={on || undefined} aria-pressed={pressed} aria-label={label}>{icon}{children}</Button>} />
    <TooltipContent density="compact" side="bottom"><span>{label}</span>{shortcut && <Kbd size="xs">{shortcut}</Kbd>}</TooltipContent>
  </Tooltip>
}
