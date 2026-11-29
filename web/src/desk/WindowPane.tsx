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
      <BreadcrumbList className="gap-1 font-mono text-xs">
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
                      className="h-6 max-w-44 truncate px-1.5 font-mono text-muted-foreground text-xs hover:text-foreground"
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
    <div
      data-slot="window-tile-header"
      className="flex h-8 shrink-0 items-center gap-1.5 border-b border-border bg-card/60 pr-1.5 pl-2.5 font-mono text-xs"
    >
      {onBack && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          onClick={onBack}
          title="Back"
          aria-label="Back"
        >
          <Icon name="chevron-left" size={13} />
        </Button>
      )}
      {icon && <Icon name={icon} size={13} className="shrink-0 text-primary" />}
      {systemLabel && (
        <>
          <span className="shrink-0 font-semibold text-info">{systemLabel}</span>
          <span className="text-muted-foreground/60">·</span>
        </>
      )}
      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</span>
      {actions}
      {onExpand && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          onClick={onExpand}
          title="Open as a page (Enter)"
          aria-label="Open as a page"
        >
          <Icon name="maximize-2" size={12} />
        </Button>
      )}
      {onPopOut && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          onClick={onPopOut}
          title={popOutTitle}
          aria-label={popOutTitle}
        >
          <Icon name="external-link" size={12} />
        </Button>
      )}
      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
          onClick={onClose}
          title="Close (Esc)"
          aria-label="Close pane"
        >
          <Icon name="x" size={13} />
        </Button>
      )}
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
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && keyIsOurs(root, e)) {
        e.preventDefault()
        e.stopPropagation()
        onOpenChange(false)
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [open, onOpenChange])

  if (!open) return null

  return (
    <div
      ref={root as RefObject<HTMLDivElement>}
      data-slot="window-modal-scrim"
      className="absolute inset-0 z-30 grid place-items-center bg-black/55 p-4"
      onClick={() => onOpenChange(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="flex w-[min(28rem,94%)] flex-col gap-3 rounded-md border border-border bg-card p-4 text-xs shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="font-semibold text-foreground text-sm">{title}</div>
            {description && <div className="text-muted-foreground text-xs">{description}</div>}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
          >
            <Icon name="x" size={13} />
          </Button>
        </div>
        {children && <div className="flex flex-col gap-2.5">{children}</div>}
        {footer && <div className="flex items-center justify-end gap-2 pt-1">{footer}</div>}
      </div>
    </div>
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
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && keyIsOurs(root, e)) {
        e.preventDefault()
        e.stopPropagation()
        onOpenChange(false)
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [open, onOpenChange])

  if (!open) return null

  return (
    <aside
      ref={root}
      data-slot="window-drawer"
      className="absolute inset-x-0 bottom-0 z-25 flex h-[62%] flex-col rounded-t-lg border-t border-border bg-card shadow-2xl md:inset-y-0 md:right-0 md:left-auto md:h-auto md:w-[min(26rem,92%)] md:rounded-none md:border-t-0 md:border-l"
    >
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border bg-card/60 pr-1.5 pl-3 font-mono text-xs">
        {eyebrow && <span className="text-[10px] text-primary uppercase tracking-wider">{eyebrow}</span>}
        {title && <span className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</span>}
        {!title && <span className="flex-1" />}
        {actions}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
          onClick={() => onOpenChange(false)}
          title="Close (Esc)"
          aria-label="Close drawer"
        >
          <Icon name="x" size={13} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3.5">{children}</div>
    </aside>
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
  listWidthClass = "md:w-[44%] lg:w-[40%]",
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
      if (isOwnerTyping(e) || !keyIsOurs(stageRoot, e)) return
      if (e.key === "Escape" && onEscape) {
        // Let window modal or cite drawer close first if open
        if (citeDrawer) return
        if (document.querySelector('[data-slot="window-modal-scrim"], [data-slot="window-drawer"]')) return
        const handled = onEscape()
        if (handled !== false) {
          e.preventDefault()
          e.stopPropagation()
        }
      } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && onEnter) {
        if (citeDrawer) return
        if (document.querySelector('[data-slot="window-modal-scrim"], [data-slot="window-drawer"]')) return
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
      className={`relative flex min-h-0 min-w-0 flex-1 overflow-hidden ${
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
            ? `${tool ? "hidden md:flex md:flex-1" : `hidden md:flex md:shrink-0 ${listWidthClass}`} ${
                useTiles ? "" : "md:border-r md:border-border"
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
