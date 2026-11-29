import type { ReactNode } from "react"
import { ViewToolbar, type ViewToolbarProps } from "@/components/ui/view-toolbar"

export interface ViewHeaderProps extends ViewToolbarProps {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  breadcrumbs?: ReactNode
}
export function ViewHeader({ title, description, icon, breadcrumbs, primaryAction, actions, children }: ViewHeaderProps) {
  return <header data-slot="view-header" className="flex min-w-0 flex-col gap-2 border-b border-border px-3 py-2">
    {breadcrumbs && <nav aria-label="Breadcrumbs" className="min-w-0 type-label text-muted-foreground">{breadcrumbs}</nav>}
    <div className="flex min-w-0 items-start gap-2">
      {icon && <span aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
      <div className="min-w-0 flex-1"><h2 className="type-title wrap-break-word">{title}</h2>{description && <p className="type-body text-muted-foreground wrap-break-word">{description}</p>}</div>
    </div>
    {(primaryAction || actions?.length || children) && <ViewToolbar primaryAction={primaryAction} actions={actions}>{children}</ViewToolbar>}
  </header>
}
