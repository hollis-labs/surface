import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"

export type TileTone = "info" | "success" | "warning" | "attention"

/** A metric is focusable only when it has a destination. */
export function MetricTile({
  label,
  value,
  detail,
  icon,
  tone = "info",
  onSelect,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: ReactNode
  tone?: TileTone
  onSelect?: () => void
}) {
  const content = (
    <>
      {icon}
      <span className="type-body">{label}</span>
      <span className="type-heading tabular-nums">{value}</span>
      {detail != null && <span className="type-meta">{detail}</span>}
    </>
  )
  return onSelect ? (
    <Button type="button" data-surface-metric={tone} variant="ghost" onClick={onSelect}>
      {content}
    </Button>
  ) : (
    <div data-surface-metric={tone}>{content}</div>
  )
}

/** One scroll owner. On narrow panels the inspector follows the content. */
export function DashboardLayout({
  header,
  metrics,
  children,
  inspector,
}: {
  header: ReactNode
  metrics?: ReactNode
  children: ReactNode
  inspector?: ReactNode
}) {
  return (
    <div data-surface-dashboard-host="" className="w-full min-w-0">
      <div data-surface-dashboard="">
        <div>
          {header}
          {metrics && <div data-surface-metrics="">{metrics}</div>}
          {children}
        </div>
        {inspector && <aside>{inspector}</aside>}
      </div>
    </div>
  )
}
