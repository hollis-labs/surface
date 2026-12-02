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
    const hasMidTools = Boolean(viewSwitch || primaryAction || actions?.length || children)
    return (
      <header
        data-slot="view-header"
        data-compact="true"
        className={cn(
          "@container/view-header flex min-h-10 min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border px-3 py-1.5",
          className,
        )}
      >
        <div
          className={cn(
            "order-1 flex min-w-0 flex-1 items-center gap-x-2 overflow-hidden",
            breadcrumbs ? "min-w-36" : "",
          )}
        >
          {leading && <div className="flex shrink-0 items-center">{leading}</div>}
          {icon && <span aria-hidden="true" className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
          {breadcrumbs ? (
            <div className="min-w-0 flex-1 overflow-hidden">{breadcrumbs}</div>
          ) : (
            title && (
              <h2
                className={cn(
                  "min-w-0 truncate type-title text-foreground",
                  summary ? "max-w-[55%] shrink-0" : "",
                )}
              >
                {title}
              </h2>
            )
          )}
          {summary && <span className="min-w-0 flex-1 truncate type-label text-muted-foreground">{summary}</span>}
        </div>
        {hasMidTools && (
          <div className="order-3 flex w-full max-w-full min-w-0 flex-wrap items-center gap-2 @2xl/view-header:order-2 @2xl/view-header:ml-auto @2xl/view-header:w-auto">
            {viewSwitch && <div className="flex shrink-0 items-center">{viewSwitch}</div>}
            {(primaryAction || actions?.length || children) && (
              <ViewToolbar inline primaryAction={primaryAction} actions={actions}>
                {children}
              </ViewToolbar>
            )}
          </div>
        )}
        {trailing && (
          <div
            className={cn(
              "order-2 flex shrink-0 items-center gap-1 @2xl/view-header:order-3",
              !hasMidTools && "@2xl/view-header:ml-auto",
            )}
          >
            {hasMidTools && (
              <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px shrink-0 bg-border @2xl/view-header:block" />
            )}
            {trailing}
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
