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
  /** Keep the primary action beside the title and give an operational summary a full row on narrow panes. */
  narrowSummaryRow?: boolean
  /** Place compact view switches and filters beside the summary, leaving trailing actions at the far edge. */
  controlsAlign?: "start" | "end"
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
  narrowSummaryRow = false,
  controlsAlign = "end",
  primaryAction,
  actions,
  trailing,
  children,
  className,
}: ViewHeaderProps) {
  if (compact && narrowSummaryRow) {
    return (
      <header data-slot="view-header" data-compact="true" className={cn("@container/view-header flex min-h-(--size-view-header) shrink-0 flex-col justify-center border-b border-border", className)}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-2 @2xl/view-header:flex-nowrap @2xl/view-header:px-2 @2xl/view-header:py-0">
          <div className="order-1 flex min-w-0 flex-1 items-center gap-2 @2xl/view-header:flex-initial">
            {leading}
            {icon}
            {breadcrumbs ?? <h2 className="min-w-0 truncate type-title">{title}</h2>}
          </div>
          {summary && <div className="order-3 min-w-0 basis-full type-label text-muted-foreground @2xl/view-header:order-2 @2xl/view-header:flex-1 @2xl/view-header:truncate">{summary}</div>}
          {viewSwitch && <div className="order-4 flex shrink-0 @2xl/view-header:order-3">{viewSwitch}</div>}
          {(children || Boolean(actions?.length)) && (
            <div className="order-5 ml-auto @2xl/view-header:order-4">
              <ViewToolbar inline actions={actions}>{children}</ViewToolbar>
            </div>
          )}
          {primaryAction && <div className="order-2 ml-auto @2xl/view-header:order-5 @2xl/view-header:ml-0"><ViewToolbar inline primaryAction={primaryAction} /></div>}
          {trailing && <div className="order-6 flex shrink-0 items-center gap-2">
            <span aria-hidden="true" className="hidden h-4 w-px bg-border @2xl/view-header:block" />
            {trailing}
          </div>}
        </div>
      </header>
    )
  }
  if (compact) {
    const hasMidTools = Boolean(viewSwitch || primaryAction || actions?.length || children)
    return (
      <header
        data-slot="view-header"
        data-compact="true"
        className={cn(
          "@container/view-header flex min-h-view-header min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border px-2 py-0",
          className,
        )}
      >
        <div
          className={cn(
            "order-1 flex min-w-0 flex-1 items-center gap-x-2 overflow-hidden",
            controlsAlign === "start" && "@2xl/view-header:flex-initial",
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
                  controlsAlign === "start" && "@2xl/view-header:max-w-none",
                )}
              >
                {title}
              </h2>
            )
          )}
          {summary && <span className="min-w-0 flex-1 truncate type-label text-muted-foreground">{summary}</span>}
        </div>
        {hasMidTools && (
          <div className={cn("order-3 flex w-full max-w-full min-w-0 flex-wrap items-center gap-2 @2xl/view-header:order-2 @2xl/view-header:w-auto", controlsAlign === "end" && "@2xl/view-header:ml-auto")}>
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
              (!hasMidTools || controlsAlign === "start") && "@2xl/view-header:ml-auto",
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
