import type { ReactNode } from "react"
import { MoreHorizontalIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"

export interface ViewAction {
  id: string
  label: string
  icon?: ReactNode
  shortcut?: string
  onSelect: () => void
  disabled?: boolean
  pending?: boolean
}
export interface ViewToolbarProps {
  primaryAction?: ViewAction
  actions?: ViewAction[]
  children?: ReactNode
  /** Trailing custom control (e.g. a view-specific overflow menu) placed after primary and secondary actions. */
  trailing?: ReactNode
  /** Compact inline mode for single-line headers: sizes to content instead of claiming full width. */
  inline?: boolean
}
/** One labelled primary action. Secondary actions are named icons, with menu overflow. */
export function ViewToolbar({ primaryAction, actions = [], children, trailing, inline = false }: ViewToolbarProps) {
  for (const action of actions) if (!action.icon) throw new Error(`Secondary action ${action.id} needs an icon and label`)
  const primary = primaryAction
  const showActionsClass = inline ? "hidden items-center gap-1 @sm/view-header:flex" : "hidden items-center gap-1 @sm/view-toolbar:flex"
  const overflowClass =
    actions.length <= 3
      ? inline
        ? "@sm/view-header:hidden"
        : "@sm/view-toolbar:hidden"
      : undefined
  return <div
    data-slot="view-toolbar"
    className={
      inline
        ? "flex max-w-full min-w-0 flex-wrap items-center gap-2"
        : "@container/view-toolbar flex w-full min-w-0 flex-wrap items-center gap-2"
    }
    role="group"
    aria-label="View actions"
  >
    {children && (
      <div className={inline ? "flex max-w-full min-w-0 flex-wrap items-center gap-2" : "flex min-w-0 flex-1 flex-wrap items-center gap-2"}>
        {children}
      </div>
    )}
    {(primary || actions.length > 0 || trailing) && (
      <div className={inline ? "flex min-w-0 items-center gap-1" : "ml-auto flex min-w-0 items-center gap-1"}>
        {primary && <Button size="sm" onClick={primary.onSelect} disabled={primary.disabled || primary.pending} aria-busy={primary.pending || undefined}>
          {primary.pending ? <Spinner /> : primary.icon}{primary.label}
        </Button>}
        {actions.length > 0 && <div className={showActionsClass}>
          {actions.slice(0, 3).map(action => <IconButton key={action.id} label={action.label} icon={action.pending ? <Spinner /> : action.icon} shortcut={action.shortcut} disabled={action.disabled || action.pending} aria-busy={action.pending || undefined} onClick={action.onSelect} />)}
        </div>}
        {actions.length > 0 && <div className={overflowClass}>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="chrome-icon" size="icon-sm" aria-label="More actions"><MoreHorizontalIcon /></Button>} />
            <DropdownMenuContent align="end">
              {actions.map(action => <DropdownMenuItem key={action.id} disabled={action.disabled || action.pending} onClick={action.onSelect}>{action.pending ? <Spinner /> : action.icon}{action.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>}
        {trailing && inline && Boolean(children || primary || actions.length > 0) && (
          <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />
        )}
        {trailing}
      </div>
    )}
  </div>
}
