/**
 * Module window containment & pane model (P1, P3).
 *
 * Implements the confirmed combined containment rule (`module_containment_combined_rule_20261128`
 * and `inner_tile_focus_frame_green_20261128`):
 * - Click = peek in an aside pane beside the list (`aside`).
 * - Enter or the expand button = work on it as a full page (`page`) with a breadcrumb in the
 *   module header (`WindowBreadcrumbs`).
 * - A note, file, or web page tiles beside the item as a system instance (`tool` tile).
 * - Never more than two panes side by side.
 * - Focused inner tile gets a 1px green gradient frame (`data-slot="window-tile"` +
 *   `data-focused="true"`), while the desk window keeps the 2px amber accent frame.
 * - A decision is a window-scoped modal (`WindowModal`) over that module window only.
 * - A reference is a window-scoped drawer (`WindowDrawer` / `WindowCiteDrawer`) on its edge.
 * - Esc closes the topmost layer first: modal -> drawer -> tool tile -> page (returns to aside
 *   or list) -> aside.
 * - Narrow layout: renders only the deepest active pane with a back link.
 */
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { SectionLabel } from "@/components/ui/section-label"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { ViewHeader } from "@/components/ui/view-header"
import { useCiteDrawer } from "../cite/store.ts"
import { Icon } from "../sdk/icon"
import { isOwnerTyping } from "../sdk/typing"

/** Whether a key event belongs to the window `root` sits in: its target is in that window, or
 * nothing has the focus. A key pressed in another window is that window's. */
function keyIsOurs(root: RefObject<Element | null>, e: KeyboardEvent): boolean {
  const win = root.current?.closest("[data-window]")
  if (!win) return true
  const t = e.target instanceof Node ? e.target : null
  return !t || t === document.body || t === document.documentElement || win.contains(t)
}

export interface WindowCrumb {
  id: string
  label: string
  onSelect?: () => void
}

/**
 * Shared Breadcrumb trail for module headers (Contract Rule 4).
 */
export function WindowBreadcrumbs({ crumbs, className }: { crumbs: WindowCrumb[]; className?: string }) {
  if (crumbs.length === 0) return null
  return (
    <Breadcrumb className={className}>
      <BreadcrumbList className="gap-1 type-chrome">
        {crumbs.map((c, idx) => {
          const isLast = idx === crumbs.length - 1
          return (
            <BreadcrumbItem key={c.id} className="gap-1">
              {idx > 0 && <BreadcrumbSeparator className="text-muted-foreground/60" />}
              {isLast || !c.onSelect ? (
                <BreadcrumbPage className="max-w-56 truncate font-semibold text-foreground">{c.label}</BreadcrumbPage>
              ) : (
                <BreadcrumbLink
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className=" max-w-44 truncate  text-muted-foreground hover:text-foreground"
                      onClick={c.onSelect}
                    >
                      {c.label}
                    </Button>
                  }
                />
              )}
            </BreadcrumbItem>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

/**
 * Compact header bar for an aside pane, full page, or inner tool tile.
 * Includes optional Back button, system module label, Expand-to-page button,
 * Pop-out button (Contract Rule 3), extra actions, and Close button.
 */
export function WindowPaneHeader({
  title,
  systemLabel,
  icon,
  onBack,
  onExpand,
  onPopOut,
  popOutTitle = "Open in a new window",
  onClose,
  actions,
}: {
  title: ReactNode
  /** System module name when hosting a system instance (e.g. "Notes", "Files", "Browser"). */
  systemLabel?: string
  icon?: string
  onBack?: () => void
  onExpand?: () => void
  onPopOut?: () => void
  popOutTitle?: string
  onClose?: () => void
  actions?: ReactNode
}) {
  return (
    <div data-slot="window-tile-header" className="shrink-0">
      <ViewHeader
        title={title}
        description={systemLabel}
        icon={icon ? <Icon name={icon} size={16} /> : undefined}
        primaryAction={
          onBack ? { id: "back", label: "Back", icon: <Icon name="chevron-left" />, onSelect: onBack } : undefined
        }
        actions={[
          ...(onExpand
            ? [
                {
                  id: "expand",
                  label: "Open as a page",
                  shortcut: "Enter",
                  icon: <Icon name="maximize-2" />,
                  onSelect: onExpand,
                },
              ]
            : []),
          ...(onPopOut
            ? [{ id: "pop-out", label: popOutTitle, icon: <Icon name="external-link" />, onSelect: onPopOut }]
            : []),
          ...(onClose
            ? [{ id: "close", label: "Close pane", shortcut: "Esc", icon: <Icon name="x" />, onSelect: onClose }]
            : []),
        ]}
      >
        {actions}
      </ViewHeader>
    </div>
  )
}

/**
 * Window-scoped modal (P3): renders a scrim and dialog inside the module window
 * rather than covering the entire desk, so other windows and the agent panel remain usable.
 */
export function WindowModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children && <div className="flex flex-col gap-2.5">{children}</div>}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Window-scoped edge drawer (P3): slides out on the module window's right edge
 * (or bottom edge on narrow viewports).
 */
export function WindowDrawer({
  open,
  onOpenChange,
  title,
  eyebrow,
  actions,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent width="md" responsiveSide="right-to-bottom">
        <SheetHeader>
          {eyebrow && <SectionLabel>{eyebrow}</SectionLabel>}
          <SheetTitle>{title || eyebrow || "Details"}</SheetTitle>
          {actions}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto p-3">{children}</div>
      </SheetContent>
    </Sheet>
  )
}

export interface WindowStageProps {
  /** Primary list / board / grid content. */
  list: ReactNode
  /** Optional width class for the list pane when an aside is open (default: "md:w-[42%] lg:w-[38%]"). */
  listWidthClass?: string
  /** Optional aside peek pane (shown beside `list` when `!page && !tool`). */
  aside?: ReactNode
  /** Optional full-page item pane (replaces `list` when `page` is true; tiles beside `tool` when `tool` is present). */
  page?: ReactNode
  /** Optional system instance / tool tile (shown beside `page` or `aside`, max 2 panes total). */
  tool?: ReactNode
  /** When true, renders panes as inner tiles with the 1px green focus frame on the active tile. */
  tiled?: boolean
  /** Ordered Escape handler: called when the user presses Esc and no modal or cite drawer is open. */
  onEscape?: () => boolean
  /** Optional Enter handler: e.g. to promote an open aside to a full page. */
  onEnter?: () => boolean
  className?: string
}

/**
 * Two-pane stage container for a module window (P1).
 * Enforces the 2-pane maximum, green inner tile focus frame when `tiled` or `tool` is active,
 * narrow-viewport single-pane stack, and ordered `Esc` layer closing.
 */
export function WindowStage({
  list,
  listWidthClass = "@3xl/stage:w-[44%] @5xl/stage:w-[40%]",
  aside,
  page,
  tool,
  tiled = false,
  onEscape,
  onEnter,
  className = "",
}: WindowStageProps) {
  const citeDrawer = useCiteDrawer()
  const useTiles = tiled || Boolean(tool)
  const [focusedTile, setFocusedTile] = useState<"primary" | "secondary">("secondary")

  useEffect(() => {
    if (tool || aside) setFocusedTile("secondary")
    else setFocusedTile("primary")
  }, [tool, aside])

  const stageRoot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!onEscape && !onEnter) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isOwnerTyping(e) || !keyIsOurs(stageRoot, e)) return
      if (e.key === "Escape" && onEscape) {
        // Let window modal or cite drawer close first if open
        if (citeDrawer) return
        if (
          stageRoot.current
            ?.closest("[data-window]")
            ?.querySelector('[data-slot="dialog-content"], [data-slot="sheet-content"]')
        )
          return
        const handled = onEscape()
        if (handled !== false) {
          e.preventDefault()
          e.stopPropagation()
        }
      } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && onEnter) {
        if (citeDrawer) return
        if (
          stageRoot.current
            ?.closest("[data-window]")
            ?.querySelector('[data-slot="dialog-content"], [data-slot="sheet-content"]')
        )
          return
        const handled = onEnter()
        if (handled === true) {
          e.preventDefault()
          e.stopPropagation()
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onEscape, onEnter, citeDrawer])

  // Determine the two visible panes (never more than 2 panes side by side):
  // - If `tool` is open: primary is `page ?? aside ?? list`, secondary is `tool`.
  // - Else if `page` is open: primary is `page` (full width), no secondary.
  // - Else if `aside` is open: primary is `list`, secondary is `aside`.
  // - Else: primary is `list` (full width).
  const primaryPane = tool ? (page ?? aside ?? list) : page ? page : list
  const secondaryPane = tool ? tool : page ? null : aside
  const isSplit = Boolean(secondaryPane)

  return (
    <div
      ref={stageRoot}
      data-slot="window-stage"
      data-tiled={useTiles}
      data-split={isSplit}
      className={`@container/stage relative flex min-h-0 min-w-0 flex-1 overflow-hidden ${
        useTiles && isSplit ? "gap-1.5 bg-desk p-1.5" : ""
      } ${className}`}
    >
      {/* Primary pane (hidden on narrow viewports when a secondary pane is open) */}
      <div
        data-slot={useTiles && isSplit ? "window-tile" : "window-pane"}
        data-focused={useTiles && isSplit ? focusedTile === "primary" : undefined}
        onPointerDownCapture={() => setFocusedTile("primary")}
        onFocusCapture={() => setFocusedTile("primary")}
        className={`flex min-h-0 min-w-0 flex-col overflow-hidden ${
          isSplit
            ? `${tool ? "hidden @3xl/stage:flex @3xl/stage:flex-1" : `hidden @3xl/stage:flex @3xl/stage:shrink-0 ${listWidthClass.replaceAll("md:", "@3xl/stage:").replaceAll("lg:", "@5xl/stage:")}`} ${
                useTiles ? "" : "@3xl/stage:border-r @3xl/stage:border-border"
              }`
            : "flex-1"
        }`}
      >
        {primaryPane}
      </div>

      {/* Secondary pane (aside or tool tile) */}
      {secondaryPane && (
        <div
          data-slot={useTiles ? "window-tile" : "window-pane"}
          data-focused={useTiles ? focusedTile === "secondary" : undefined}
          onPointerDownCapture={() => setFocusedTile("secondary")}
          onFocusCapture={() => setFocusedTile("secondary")}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
        >
          {secondaryPane}
        </div>
      )}
    </div>
  )
}
