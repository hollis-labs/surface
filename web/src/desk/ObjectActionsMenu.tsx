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
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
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
import { IconButton } from "@/components/ui/icon-button"
import { Input } from "@/components/ui/input"
import { Markdown } from "@/components/ui/markdown"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { Toast } from "@/components/ui/toast"
import { Icon } from "../sdk/icon"
import {
  type CanonicalActionGroup,
  createObjectActionContext,
  formatObjectRef,
  normalizeActionGroup,
  type ObjectActionDef,
  type ObjectRef,
  type PublishPlan,
  planPublish,
  requestMarkPrompt,
  requestPublish,
  submitObjectMark,
  useMarkPrompt,
  useObjectActions,
  usePublishRequest,
  useSendRequest,
} from "../sdk/objectActions"
import { registerSendToCiteAction } from "./send-to-cite-action"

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

// Use the actual pinned action bar, including wrapped actions and floating
// windows. Keep the notification out of its way without moving the controls.
function ActionToast({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const toast = ref.current
    if (!toast) return
    const doc = toast.ownerDocument
    const win = doc.defaultView
    if (!win) return
    // Stay on the new edge as focus moves along adjacent rows. Following each
    // row would move the notice on every keystroke.
    let atTop = false
    const place = () => {
      const gap = Number.parseFloat(win.getComputedStyle(toast).bottom) || 0
      const { left, right, height } = toast.getBoundingClientRect()
      const base = win.innerHeight - gap
      const overlaps = (rect: DOMRect, bottom: number, margin = 0) =>
        rect.right > left - margin &&
        rect.left < right + margin &&
        rect.top < bottom + margin &&
        rect.bottom > bottom - height - margin
      const bars = Array.from(doc.querySelectorAll('[data-slot="foot-line"][data-variant="action-bar"]'))
        .map((bar) => bar.getBoundingClientRect())
        .filter((bar) => bar.width && bar.height)
        .sort((a, b) => b.top - a.top)
      let lower = base
      for (const bar of bars) {
        if (overlaps(bar, lower)) lower = bar.top - gap
      }
      lower = Math.max(height + gap, lower)

      // A quick Back can replace the entire detail pane while its confirmation
      // is still visible. Protect the restored row, including its sibling actions.
      const target = doc.activeElement
      const focus =
        target && target !== doc.body && target !== doc.documentElement
          ? (target.closest('[data-slot="item"], [data-slot="navigation-row"]') ?? target).getBoundingClientRect()
          : null
      const canvasTop = doc.querySelector('[data-slot="desktop-canvas"]')?.getBoundingClientRect().top ?? 0
      const listTop = target?.closest('[data-slot="sidebar-body"]')?.getBoundingClientRect().top ?? 0
      const upper = Math.max(0, canvasTop, listTop) + gap + height
      if (focus && overlaps(focus, lower, gap)) atTop = true
      if (upper >= lower || (focus && overlaps(focus, upper, gap)) || bars.some((bar) => overlaps(bar, upper))) {
        atTop = false
      }
      toast.style.translate = `0 ${Math.min(0, (atTop ? upper : lower) - base)}px`
    }
    const observer = new ResizeObserver(place)
    observer.observe(toast)
    for (const bar of doc.querySelectorAll('[data-slot="foot-line"][data-variant="action-bar"]')) observer.observe(bar)
    win.addEventListener("resize", place)
    doc.addEventListener("scroll", place, true)
    doc.addEventListener("focusin", place)
    place()
    return () => {
      observer.disconnect()
      win.removeEventListener("resize", place)
      doc.removeEventListener("scroll", place, true)
      doc.removeEventListener("focusin", place)
    }
  }, [])

  return (
    <div
      ref={ref}
      role="status"
      data-slot="object-action-toast"
      className="pointer-events-none fixed right-3 bottom-3 z-50 max-w-[calc(100%-24px)]"
    >
      <Toast title={message} />
    </div>
  )
}

export function ObjectActionToastHost() {
  // Send to… on references' cards and records, drawn only where its confirmation can be.
  useEffect(() => registerSendToCiteAction(showObjectActionToast), [])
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
      {msg && <ActionToast message={msg} />}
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
            <DialogTitle>Add note to {promptReq?.obj.title || promptReq?.ref}</DialogTitle>
            <DialogDescription>{promptReq?.ref}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            rows={4}
            placeholder="Write a note or mark pinned to this object…"
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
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
      <PublishDialog />
      <SendConfirmDialog />
    </>
  )
}

/**
 * Send to…: names the target and what goes to it, and sends only when the owner chooses Send.
 * Cancel (the default focus), Escape and closing all send nothing.
 */
function SendConfirmDialog() {
  const req = useSendRequest()
  const cancel = useRef<HTMLButtonElement | null>(null)
  // Every request starts on Cancel: one that replaces another while the dialog stays open, or one
  // opened right after a Send, must not keep the focus the last one left on Send.
  useEffect(() => {
    if (!req) return
    const frame = requestAnimationFrame(() => cancel.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [req])
  return (
    <Dialog open={Boolean(req)} onOpenChange={(open) => !open && req?.answer(false)}>
      <DialogContent className="sm:max-w-md" initialFocus={cancel}>
        <DialogHeader>
          <DialogTitle>Send to {req?.target.label}?</DialogTitle>
          <DialogDescription>Nothing is sent until you choose Send.</DialogDescription>
        </DialogHeader>
        {req ? (
          <dl data-slot="send-plan" className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 type-meta">
            <dt className="text-muted-foreground">To</dt>
            <dd className="wrap-anywhere">{req.target.label}</dd>
            {req.target.detail ? (
              <>
                <dt className="text-muted-foreground">Where</dt>
                <dd className="wrap-anywhere">{req.target.detail}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">Sends</dt>
            <dd className="wrap-anywhere">{req.obj.title ? `${req.obj.title} (${req.ref})` : req.ref}</dd>
          </dl>
        ) : null}
        <DialogFooter>
          <Button ref={cancel} variant="ghost" size="xs" onClick={() => req?.answer(false)}>
            Cancel
          </Button>
          <Button size="xs" onClick={() => req?.answer(true)}>
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`

/**
 * Publish to artifacts: says exactly which file is sent (machine and path, size) and where it
 * goes (the service, the seat, the artifact it becomes) before anything is sent; then where it is,
 * as a reference that opens it.
 */
function PublishDialog() {
  const req = usePublishRequest()
  const [plan, setPlan] = useState<PublishPlan | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const obj = req?.obj
  useEffect(() => {
    setPlan(null)
    setError("")
    if (!obj) return
    setBusy(true)
    planPublish(obj, false)
      .then(setPlan)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }, [obj])
  const done = plan?.published
  const close = () => requestPublish(null)
  return (
    <Dialog open={Boolean(req)} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{done ? "Published" : "Publish to artifacts"}</DialogTitle>
          <DialogDescription>
            {done
              ? "The file is stored as a new version. Its reference opens it."
              : "One file is sent to the artifacts service as it is now. Nothing is sent until you publish."}
          </DialogDescription>
        </DialogHeader>
        {busy && !plan ? <Spinner /> : null}
        {plan ? (
          <dl data-slot="publish-plan" className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 type-meta">
            <dt className="text-muted-foreground">From</dt>
            <dd className="wrap-anywhere">{plan.source}</dd>
            <dt className="text-muted-foreground">Size</dt>
            <dd>{bytes(plan.size)}</dd>
            <dt className="text-muted-foreground">To</dt>
            <dd className="wrap-anywhere">{plan.service}</dd>
            <dt className="text-muted-foreground">As seat</dt>
            <dd>{plan.seat}</dd>
            <dt className="text-muted-foreground">Artifact</dt>
            <dd className="wrap-anywhere">
              {done ? `${done.id}, version ${done.version}` : `${plan.artifact} (a new version if it exists)`}
            </dd>
            <dt className="text-muted-foreground">File name</dt>
            <dd className="wrap-anywhere">{plan.filename}</dd>
          </dl>
        ) : null}
        {done ? (
          <div data-slot="publish-result" className="type-body">
            <Markdown>{done.url}</Markdown>
          </div>
        ) : null}
        {error ? <p className="type-meta text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="ghost" size="xs" onClick={close}>
            {done ? "Close" : "Cancel"}
          </Button>
          {!done ? (
            <Button
              size="xs"
              disabled={!plan || busy}
              onClick={() => {
                if (!obj) return
                setBusy(true)
                setError("")
                planPublish(obj, true)
                  .then(setPlan)
                  .catch((e: Error) => setError(e.message))
                  .finally(() => setBusy(false))
              }}
            >
              {busy && plan ? "Publishing…" : "Publish"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
          <DropdownMenuLabel className="flex items-center gap-1.5 truncate  text-muted-foreground">
            <span className="truncate">{obj.title || refText}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <div className="px-1.5 pb-1" onKeyDown={(e) => e.stopPropagation()}>
          <Input
            controlSize="xs"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter actions…"
            aria-label="Filter object actions"
          />
        </div>
        <DropdownMenuSeparator />
        {activeGroups.length === 0 ? (
          <p className="px-2 py-2 text-center type-label text-muted-foreground">No matching actions</p>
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
        <IconButton
          key={qa.id}
          variant="chrome-icon"
          size="icon-xs"
          title={qa.label}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onAction?.(qa.id)
            void qa.run?.(obj, ctx)
          }}
          label={qa.label}
          icon={<Icon name={qa.icon ?? "sparkles"} className="size-3.5" />}
        />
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
