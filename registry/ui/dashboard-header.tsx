import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

export interface DashboardDestination {
  id: string
  label: string
  icon?: ReactNode
  count?: number
  disabled?: boolean
}

/** Place in a ShellHeader. A compact pane moves the same navigation under the
 * identity and actions, retaining one keyboard stop per destination. */
export function DashboardHeader({
  identity,
  destinations,
  current,
  onNavigate,
  label,
  actions,
}: {
  identity: ReactNode
  destinations: readonly DashboardDestination[]
  current: string
  onNavigate: (id: string) => void
  label: string
  actions?: ReactNode
}) {
  return (
    <div
      data-slot="dashboard-header"
      className="@container/bar w-full border-b border-border bg-header-surface shadow-lift"
    >
      <div className="mx-auto grid w-[94%] max-w-[91.25rem] grid-cols-[minmax(0,1fr)_auto] items-center @min-[59rem]/bar:flex @min-[59rem]/bar:min-h-16 @min-[59rem]/bar:gap-2 @min-[68rem]/bar:gap-4 @min-[79rem]/bar:gap-7.5">
        <div className="flex min-h-12 shrink-0 items-center gap-2.5 overflow-hidden type-heading text-dashboard-brand tracking-wider whitespace-nowrap [font-variant:small-caps] @min-[40rem]/bar:min-h-13.5 @min-[68rem]/bar:text-dashboard-brand-lg">
          {identity}
        </div>
        <nav
          aria-label={label}
          className="order-last col-span-full grid min-w-0 grid-cols-4 items-stretch justify-between pb-1 @min-[40rem]/bar:flex @min-[40rem]/bar:min-h-12.5 @min-[40rem]/bar:pb-0 @min-[59rem]/bar:order-none @min-[59rem]/bar:min-h-16 @min-[59rem]/bar:self-stretch @min-[59rem]/bar:overflow-x-auto @min-[86rem]/bar:gap-1.5"
        >
          {destinations.map(({ id, icon, label, count, disabled }) => (
            <span
              key={id}
              className="flex min-w-0 flex-col border-b-2 border-transparent has-[[aria-current]]:border-primary"
            >
              <Button
                variant="tab"
                size="xs"
                type="button"
                aria-current={current === id ? "page" : undefined}
                disabled={disabled}
                onClick={() => onNavigate(id)}
                className="min-h-9.5 min-w-0 flex-1 gap-1 @min-[79rem]/bar:gap-2"
              >
                <span
                  className={
                    current === id ? "inline-flex items-center gap-2 text-primary" : "inline-flex items-center gap-2"
                  }
                >
                  {icon && (
                    <span aria-hidden="true" className="hidden @min-[79rem]/bar:inline-flex">
                      {icon}
                    </span>
                  )}
                  <span className="type-meta whitespace-normal wrap-anywhere @min-[40rem]/bar:type-chrome">
                    {label}
                  </span>
                </span>
                {!!count && (
                  <Badge size="xs" tone="primary">
                    {count}
                  </Badge>
                )}
              </Button>
            </span>
          ))}
        </nav>
        {actions && <div className="ml-auto flex shrink-0 items-center gap-0.5">{actions}</div>}
      </div>
    </div>
  )
}

/** One page-level heading. */
export function DashboardTitle({ children }: { children: ReactNode }) {
  return <h1 className="type-display wrap-anywhere">{children}</h1>
}
