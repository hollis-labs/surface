/**
 * Reusable `<ObjectActionsMenu />` component for any referenceable object in Surface (P6).
 *
 * Features:
 * - Optional quick action row (`showQuickRow`) of up to 3 icon actions beside the menu trigger.
 * - Always-shown, auto-focused search input at the top of the menu.
 * - Fixed group order: Open, Copy, Share, Organize, Save, custom (the kind's own), danger last.
 * - Right-click & keyboard trigger support (`<ObjectContextArea>`).
 * - Visible toast notification (`<ObjectActionToastHost />`) and in-app note modal (`<MarkPromptHost />`).
 */
import {
  type ComponentProps,
  type ReactNode,
  type MouseEvent as RMouseEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Icon } from "../sdk/icon"
import {
  type CanonicalActionGroup,
  createObjectActionContext,
  formatObjectRef,
  normalizeActionGroup,
  type ObjectActionDef,
  type ObjectRef,
  requestMarkPrompt,
  submitObjectMark,
  useMarkPrompt,
  useObjectActions,
} from "../sdk/objectActions"

const GROUP_ORDER: CanonicalActionGroup[] = ["open", "copy", "share", "organize", "save", "custom", "danger"]

let activeToast = ""
let toastTimer: ReturnType<typeof setTimeout> | undefined
const toastListeners = new Set<() => void>()

export function showObjectActionToast(msg: string) {
  activeToast = msg
  for (const fn of toastListeners) fn()
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    activeToast = ""
    for (const fn of toastListeners) fn()
  }, 1800)
}

export function ObjectActionToastHost() {
  const msg = useSyncExternalStore(
    (fn) => {
      toastListeners.add(fn)
      return () => toastListeners.delete(fn)
    },
    () => activeToast,
  )
  const promptReq = useMarkPrompt()
  const [noteBody, setNoteBody] = useState("")

  return (
    <>
      {msg && (
        <div
          role="status"
          data-slot="object-action-toast"
          className="pointer-events-none fixed right-3 bottom-3 z-50 flex items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1.5 font-mono text-foreground text-xs shadow-md"
        >
          <Icon name="check" className="size-3.5 text-success" />
          <span>{msg}</span>
        </div>
      )}
      <Dialog
        open={Boolean(promptReq)}
        onOpenChange={(open) => {
          if (!open) {
            requestMarkPrompt(null)
            setNoteBody("")
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Add note to {promptReq?.obj.title || promptReq?.ref}</DialogTitle>
            <DialogDescription className="font-mono text-xs">{promptReq?.ref}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            rows={4}
            placeholder="Write a note or mark pinned to this object…"
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            className="text-xs"
          />
          <DialogFooter>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                requestMarkPrompt(null)
                setNoteBody("")
              }}
            >
              Cancel
            </Button>
            <Button
              size="xs"
              disabled={!noteBody.trim()}
              onClick={() => {
                if (!promptReq || !noteBody.trim()) return
                const req = promptReq
                const text = noteBody.trim()
                requestMarkPrompt(null)
                setNoteBody("")
                void submitObjectMark(req.ref, text).then(() => req.onSaved())
              }}
            >
              Save note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export interface ObjectActionsMenuProps {
  obj?: ObjectRef
  object?: ObjectRef
  /** Optional trigger label (defaults to icon-only ellipsis button). */
  label?: string
  /** Optional trigger icon name (defaults to "ellipsis"). */
  icon?: string
  size?: ComponentProps<typeof Button>["size"]
  variant?: ComponentProps<typeof Button>["variant"]
  className?: string
  align?: "start" | "center" | "end"
  /** Show up to 3 quick icon actions directly beside the menu trigger button. */
  showQuickRow?: boolean
  /** Controlled open state (used for right-click / keyboard opening). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Called right before an action runs (e.g. to close a parent hover card). */
  onAction?: (actionId: string) => void
}

export function ObjectActionsMenu({
  obj: objProp,
  object: objectProp,
  label,
  icon = "ellipsis",
  size = "icon-xs",
  variant = "ghost",
  className,
  align = "end",
  showQuickRow = false,
  open: controlledOpen,
  onOpenChange,
  onAction,
}: ObjectActionsMenuProps) {
  const obj = objProp ?? objectProp ?? { kind: "object", id: "" }
  const actions = useObjectActions(obj)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const isOpen = controlledOpen ?? uncontrolledOpen
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next)
    onOpenChange?.(next)
    if (!next) setQuery("")
  }
  const [query, setQuery] = useState("")
  const [toast, setToast] = useState("")
  const ctx = useMemo(
    () =>
      createObjectActionContext((msg) => {
        setToast(msg)
        showObjectActionToast(msg)
        window.setTimeout(() => setToast(""), 1800)
      }),
    [],
  )

  const quickActions = useMemo(
    () => (showQuickRow ? actions.filter((a) => a.quick && a.run).slice(0, 3) : []),
    [actions, showQuickRow],
  )

  const q = query.trim().toLowerCase()
  const byGroup = useMemo(() => {
    const map = new Map<CanonicalActionGroup, ObjectActionDef[]>()
    for (const a of actions) {
      const g = normalizeActionGroup(a.group, a.danger)
      if (q) {
        const matchesSelf = a.label.toLowerCase().includes(q) || g.includes(q)
        const matchingChildren = a.children?.filter(
          (c) => (c.when ? c.when(obj) : true) && c.label.toLowerCase().includes(q),
        )
        if (!matchesSelf && (!matchingChildren || matchingChildren.length === 0)) continue
        if (!matchesSelf && matchingChildren && matchingChildren.length > 0) {
          for (const child of matchingChildren) {
            map.set(g, [
              ...(map.get(g) ?? []),
              {
                id: `${a.id}.${child.id}`,
                label: `${a.label.replace(/…$/, "")}: ${child.label}`,
                icon: child.icon ?? a.icon,
                group: g,
                run: child.run,
              },
            ])
          }
          continue
        }
      }
      map.set(g, [...(map.get(g) ?? []), a])
    }
    return map
  }, [actions, obj, q])

  const activeGroups = GROUP_ORDER.filter((g) => (byGroup.get(g)?.length ?? 0) > 0)
  const refText = formatObjectRef(obj)

  const menuEl = (
    <DropdownMenu open={isOpen} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant={variant}
            size={label ? "xs" : size}
            className={className}
            title={toast || `Actions for ${obj.title || refText}`}
            aria-label={`Actions for ${obj.title || refText}`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Icon name={icon} className="size-3.5" />
            {label && <span>{label}</span>}
          </Button>
        }
      />
      <DropdownMenuContent align={align} className="min-w-56" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-1.5 truncate font-mono text-[10.5px] text-muted-foreground">
            <span className="truncate">{obj.title || refText}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <div className="px-1.5 pb-1" onKeyDown={(e) => e.stopPropagation()}>
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter actions…"
            aria-label="Filter object actions"
            className="h-6 font-mono text-[11px]"
          />
        </div>
        <DropdownMenuSeparator />
        {activeGroups.length === 0 ? (
          <p className="px-2 py-2 text-center font-mono text-[11px] text-muted-foreground">No matching actions</p>
        ) : (
          activeGroups.map((groupKey, idx) => {
            const list = byGroup.get(groupKey) ?? []
            return (
              <div key={groupKey}>
                {idx > 0 && <DropdownMenuSeparator />}
                <DropdownMenuGroup>
                  {list.map((action) => {
                    const children = action.children?.filter((c) => (c.when ? c.when(obj) : true))
                    if (children && children.length > 0) {
                      return (
                        <DropdownMenuSub key={action.id}>
                          <DropdownMenuSubTrigger>
                            {action.icon && <Icon name={action.icon} className="size-3.5 text-muted-foreground" />}
                            <span>{action.label}</span>
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent className="min-w-48">
                            {children.map((child) => (
                              <DropdownMenuItem
                                key={child.id}
                                onClick={() => {
                                  onAction?.(child.id)
                                  void child.run(obj, ctx)
                                }}
                              >
                                {child.icon && <Icon name={child.icon} className="size-3.5 text-muted-foreground" />}
                                <span>{child.label}</span>
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )
                    }
                    return (
                      <DropdownMenuItem
                        key={action.id}
                        className={action.danger ? "text-destructive focus:text-destructive" : undefined}
                        onClick={() => {
                          onAction?.(action.id)
                          void action.run?.(obj, ctx)
                        }}
                      >
                        {action.icon && (
                          <Icon
                            name={action.icon}
                            className={`size-3.5 ${action.danger ? "text-destructive" : "text-muted-foreground"}`}
                          />
                        )}
                        <span className="flex-1">{action.label}</span>
                        {action.checked && <Icon name="check" className="size-3.5 text-primary" />}
                        {action.shortcut && <DropdownMenuShortcut>{action.shortcut}</DropdownMenuShortcut>}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuGroup>
              </div>
            )
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  if (quickActions.length === 0) return menuEl

  return (
    <span className="inline-flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      {quickActions.map((qa) => (
        <Button
          key={qa.id}
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          title={qa.label}
          aria-label={qa.label}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onAction?.(qa.id)
            void qa.run?.(obj, ctx)
          }}
        >
          <Icon name={qa.icon ?? "sparkles"} className="size-3.5" />
        </Button>
      ))}
      {menuEl}
    </span>
  )
}

/**
 * Wraps an object card or row so right-clicking or pressing the ContextMenu key (or Shift+F10 / `.`)
 * opens the object's `<ObjectActionsMenu />`.
 */
export function ObjectContextArea({
  obj,
  children,
  className,
}: {
  obj?: ObjectRef
  children: (menuProps: { open: boolean; onOpenChange: (o: boolean) => void }) => ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className={className}
      data-object-ref={obj ? `${obj.kind}:${obj.id}` : undefined}
      onContextMenu={(e: RMouseEvent) => {
        if (e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        setOpen(true)
      }}
      onKeyDown={(e) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
        }
      }}
    >
      {children({ open, onOpenChange: setOpen })}
    </div>
  )
}
