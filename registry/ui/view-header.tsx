import type { ReactNode } from "react"
import { cn } from "cn"
import { ViewToolbar, type ViewToolbarProps } from "@/components/ui/view-toolbar"

export interface ViewHeaderProps extends ViewToolbarProps {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  breadcrumbs?: ReactNode
  /** Leading control placed left of the title (e.g. SidebarToggle). */
  leading?: ReactNode
  /** Muted inline count or status summary beside the title (design-guide G2). */
  summary?: ReactNode
  /** Single-select ToggleGroup for switching how the same data is shown. */
  viewSwitch?: ReactNode
  /** Single-line header order (G2): leading · title · summary · viewSwitch · actions. */
  compact?: boolean
  className?: string
}
export function ViewHeader({
  title,
  description,
  icon,
  breadcrumbs,
  leading,
  summary,
  viewSwitch,
  compact = false,
  primaryAction,
  actions,
  children,
  className,
}: ViewHeaderProps) {
  if (compact) {
    return (
      <header
        data-slot="view-header"
        data-compact="true"
        className={cn("flex min-h-11 min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5", className)}
      >
        {leading && <div className="flex shrink-0 items-center">{leading}</div>}
        {icon && <span aria-hidden="true" className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
        <h2 className="min-w-0 truncate type-title text-foreground">{title}</h2>
        {summary && <span className="truncate type-label text-muted-foreground">{summary}</span>}
        {viewSwitch && <div className="flex shrink-0 items-center">{viewSwitch}</div>}
        {(primaryAction || actions?.length || children) && (
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
            <ViewToolbar primaryAction={primaryAction} actions={actions}>{children}</ViewToolbar>
          </div>
        )}
      </header>
    )
  }
  return <header data-slot="view-header" className={cn("flex min-w-0 shrink-0 flex-col gap-2 border-b border-border px-3 py-2", className)}>
    {breadcrumbs && <nav aria-label="Breadcrumbs" className="min-w-0 type-label text-muted-foreground">{breadcrumbs}</nav>}
    <div className="flex min-w-0 items-start gap-2">
      {leading && <div className="flex shrink-0 items-center">{leading}</div>}
      {icon && <span aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <h2 className="type-title wrap-break-word">{title}</h2>
          {summary && <span className="type-label text-muted-foreground">{summary}</span>}
        </div>
        {description && <p className="type-body text-muted-foreground wrap-break-word">{description}</p>}
      </div>
      {viewSwitch && <div className="flex shrink-0 items-center">{viewSwitch}</div>}
    </div>
    {(primaryAction || actions?.length || children) && <ViewToolbar primaryAction={primaryAction} actions={actions}>{children}</ViewToolbar>}
  </header>
}
