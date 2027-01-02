import { type ReactNode, useLayoutEffect, useRef } from "react"
import { Button } from "@/components/ui/button"

export type TileTone = "info" | "success" | "warning" | "attention"

/** A metric is focusable only when it has a destination. */
export function MetricTile({
  label,
  value,
  detail,
  icon,
  tone = "info",
  selected,
  onSelect,
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: ReactNode
  tone?: TileTone
  /** The metric currently shown in the inspector, independent of keyboard focus. */
  selected?: boolean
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
    <Button type="button" data-surface-metric={tone} aria-current={selected} variant="ghost" onClick={onSelect}>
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
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const host = root.current
    if (!host) return
    // Wrapping tiles and stacking the inspector move the focused element
    // without another focus event. Also observe the bounding scroll pane:
    // height-only changes may leave the dashboard itself the same size.
    const observer = new ResizeObserver(() => {
      const target = host.ownerDocument.activeElement
      if (target && host.contains(target) && target.matches(":focus-visible")) {
        target.scrollIntoView({ block: "nearest", inline: "nearest" })
      }
    })
    observer.observe(host)
    for (let parent = host.parentElement; parent; parent = parent.parentElement) {
      if (/^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)) {
        observer.observe(parent)
        break
      }
    }
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={root} data-surface-dashboard-host="" className="w-full min-w-0">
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
