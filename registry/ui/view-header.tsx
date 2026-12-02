import type { ReactNode } from "react"
import { cn } from "cn"
import { ViewToolbar, type ViewToolbarProps } from "@/components/ui/view-toolbar"

export interface ViewHeaderProps extends ViewToolbarProps {
  title?: ReactNode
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
  trailing,
  children,
  className,
}: ViewHeaderProps) {
  if (compact) {
    const hasTools = Boolean(viewSwitch || primaryAction || actions?.length || trailing || children)
    return (
      <header
        data-slot="view-header"
        data-compact="true"
        className={cn(
          "@container/view-header flex min-h-11 min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border px-3 pt-2 pb-2.5",
          className,
        )}
      >
        <div
          className={cn(
            "flex min-w-0 items-center gap-x-2 gap-y-0.5",
            breadcrumbs ? "min-w-36 flex-1 overflow-hidden" : "flex-wrap gap-x-2.5",
          )}
        >
          {leading && <div className="flex shrink-0 items-center">{leading}</div>}
          {icon && <span aria-hidden="true" className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
          {breadcrumbs ? (
            <div className="min-w-0 flex-1 overflow-hidden">{breadcrumbs}</div>
          ) : (
            title && <h2 className="min-w-0 truncate type-title text-foreground">{title}</h2>
          )}
          {summary && <span className="min-w-0 type-label text-muted-foreground">{summary}</span>}
        </div>
        {hasTools && (
          <div className="ml-auto flex max-w-full min-w-0 flex-wrap items-center gap-2">
            {viewSwitch && <div className="flex shrink-0 items-center">{viewSwitch}</div>}
            {(primaryAction || actions?.length || trailing || children) && (
              <ViewToolbar inline primaryAction={primaryAction} actions={actions} trailing={trailing}>
                {children}
              </ViewToolbar>
            )}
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
    {(primaryAction || actions?.length || trailing || children) && (
      <ViewToolbar primaryAction={primaryAction} actions={actions} trailing={trailing}>
        {children}
      </ViewToolbar>
    )}
  </header>
}
