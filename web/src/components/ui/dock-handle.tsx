import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon } from "lucide-react"
import { IconButton } from "@/components/ui/icon-button"
export function DockHandle({ side, expanded, onToggle, label }: { side: "left" | "right" | "top" | "bottom"; expanded: boolean; onToggle: () => void; label: string }) {
  const inward = { left: ChevronRightIcon, right: ChevronLeftIcon, top: ChevronDownIcon, bottom: ChevronUpIcon }
  const outward = { left: ChevronLeftIcon, right: ChevronRightIcon, top: ChevronUpIcon, bottom: ChevronDownIcon }
  const Icon = (expanded ? outward : inward)[side]
  return <IconButton variant="bar" size="icon-xs" label={label} aria-expanded={expanded} data-slot="dock-handle" data-side={side} icon={<Icon />} onClick={onToggle} />
}
