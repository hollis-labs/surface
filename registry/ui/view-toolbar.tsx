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
}
/** One labelled primary action. Secondary actions are named icons, with menu overflow. */
export function ViewToolbar({ primaryAction, actions = [], children }: ViewToolbarProps) {
  for (const action of actions) if (!action.icon) throw new Error(`Secondary action ${action.id} needs an icon and label`)
  const primary = primaryAction
  return <div data-slot="view-toolbar" className="@container/view-toolbar flex w-full min-w-0 flex-wrap items-center gap-2" role="group" aria-label="View actions">
    {children && <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>}
    <div className="ml-auto flex min-w-0 items-center gap-1">
      {primary && <Button size="sm" onClick={primary.onSelect} disabled={primary.disabled || primary.pending} aria-busy={primary.pending || undefined}>
        {primary.pending ? <Spinner /> : primary.icon}{primary.label}
      </Button>}
      <div className="hidden items-center gap-1 @sm/view-toolbar:flex">
        {actions.slice(0, 3).map(action => <IconButton key={action.id} label={action.label} icon={action.pending ? <Spinner /> : action.icon} shortcut={action.shortcut} disabled={action.disabled || action.pending} aria-busy={action.pending || undefined} onClick={action.onSelect} />)}
      </div>
      {actions.length > 0 && <div className={actions.length <= 3 ? "@sm/view-toolbar:hidden" : undefined}>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="chrome-icon" size="icon-sm" aria-label="More actions"><MoreHorizontalIcon /></Button>} />
          <DropdownMenuContent align="end">
            {actions.map(action => <DropdownMenuItem key={action.id} disabled={action.disabled || action.pending} onClick={action.onSelect}>{action.pending ? <Spinner /> : action.icon}{action.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>}
    </div>
  </div>
}
