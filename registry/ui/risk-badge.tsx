import type { ComponentProps } from "react"
import { Badge, type BadgeTone } from "@/components/ui/badge"

const tones: Record<"low" | "medium" | "high", BadgeTone> = { low: "neutral", medium: "warning", high: "destructive" }
export function RiskBadge({ level, ...props }: Omit<ComponentProps<typeof Badge>, "tone" | "children"> & { level: "low" | "medium" | "high" }) {
  return <Badge {...props} tone={tones[level]}>{level.charAt(0).toUpperCase() + level.slice(1)} risk</Badge>
}
