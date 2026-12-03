import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "cn"
import { PanelRightIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  claimOverlayPanel,
  hasOpenModalInScope,
  releaseOverlayPanel,
  useOverlayRegion,
} from "@/components/ui/window-scope"

/**
 * Floating inset non-modal panel (docs/taste.md §6, design-guide G15):
 * - Raised layer (--popover, --border-raised, --shadow-surface-overlay), inset 12px from edges.
 * - Never dims what is behind it, never traps focus; content underneath remains interactive.
 * - Widths sm (320), md (400), lg (560), capped at half its container minus insets.
 * - Height follows content up to container height less insets; header and footer stay pinned while
 *   OverlayPanelBody owns scrolling and becomes a labelled Tab stop when overflowing.
 * - Below 480px container width it renders as an inset bottom sheet (max 62% height).
 * - At most one per scope (window or desk); opening a second replaces the first.
 * - takeFocus={false} opens without moving focus (for agent- or app-initiated panels).
 */

type OverlayPanelContextValue = {
  open: boolean
  setOpen: (next: boolean) => void
  scope?: "desk" | "window"
  takeFocus: boolean
  panelId: symbol
  titleId?: string
  setTitleId: (id: string | undefined) => void
  titleRef: React.RefObject<HTMLElement | null>
  triggerRef: React.RefObject<HTMLElement | null>
}

const OverlayPanelContext = React.createContext<OverlayPanelContextValue | null>(null)

function useOverlayPanelContext() {
  const ctx = React.useContext(OverlayPanelContext)
  if (!ctx) throw new Error("OverlayPanel parts must be rendered inside <OverlayPanel>")
  return ctx
}

function OverlayPanel({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  scope,
  takeFocus = true,
  children,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  scope?: "desk" | "window"
  /** Take focus on open (true for user-triggered panels; false for agent/app opens). */
  takeFocus?: boolean
  children: React.ReactNode
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  const open = controlledOpen ?? uncontrolledOpen
  const [titleId, setTitleId] = React.useState<string>()
  const titleRef = React.useRef<HTMLElement | null>(null)
  const triggerRef = React.useRef<HTMLElement | null>(null)
  const panelId = React.useRef(Symbol("overlay-panel")).current

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [controlledOpen, onOpenChange],
  )

  const value = React.useMemo(
    () => ({ open, setOpen, scope, takeFocus, panelId, titleId, setTitleId, titleRef, triggerRef }),
    [open, setOpen, scope, takeFocus, panelId, titleId],
  )

  return <OverlayPanelContext.Provider value={value}>{children}</OverlayPanelContext.Provider>
}

function OverlayPanelTrigger({
  render,
  children,
  onClick,
  ...props
}: React.ComponentProps<"button"> & { render?: React.ReactElement<Record<string, unknown>> }) {
  const { open, setOpen, triggerRef } = useOverlayPanelContext()
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(e)
    if (!e.defaultPrevented) {
      triggerRef.current = e.currentTarget
      setOpen(!open)
    }
  }
  if (render) {
    return React.cloneElement(render, {
      ...props,
      "data-slot": "overlay-panel-trigger",
      "aria-expanded": open,
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        const existing = render.props.onClick as ((ev: React.MouseEvent<HTMLButtonElement>) => void) | undefined
        existing?.(e)
        handleClick(e)
      },
      children: children ?? (render.props.children as React.ReactNode),
    })
  }
  return (
    <button
      type="button"
      data-slot="overlay-panel-trigger"
      aria-expanded={open}
      onClick={handleClick}
      {...props}
    >
      {children}
    </button>
  )
}

function OverlayPanelClose({
  render,
  children,
  onClick,
  ...props
}: React.ComponentProps<"button"> & { render?: React.ReactElement<Record<string, unknown>> }) {
  const { setOpen } = useOverlayPanelContext()
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(e)
    if (!e.defaultPrevented) setOpen(false)
  }
  if (render) {
    return React.cloneElement(render, {
      ...props,
      "data-slot": "overlay-panel-close",
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        const existing = render.props.onClick as ((ev: React.MouseEvent<HTMLButtonElement>) => void) | undefined
        existing?.(e)
        handleClick(e)
      },
      children: children ?? (render.props.children as React.ReactNode),
    })
  }
  return (
    <button type="button" data-slot="overlay-panel-close" onClick={handleClick} {...props}>
      {children}
    </button>
  )
}

const OVERLAY_WIDTHS: Record<"sm" | "md" | "lg", number> = {
  sm: 320,
  md: 400,
  lg: 560,
}
const INSET = 12

function OverlayPanelContent({
  className,
  children,
  side = "right",
  width = "md",
  fullHeight = false,
  showCloseButton = true,
  onDock,
  dockLabel = "Dock as sidebar",
  scope: scopeOverride,
  style,
  ...props
}: React.ComponentProps<"aside"> & {
  side?: "right" | "left"
  width?: "sm" | "md" | "lg"
  /** Lock panel to full available container height from frame 0 to prevent layout shift during async loading. */
  fullHeight?: boolean
  showCloseButton?: boolean
  /** Optional affordance to dock the panel into a sidebar; meaning belongs to the caller. */
  onDock?: () => void
  dockLabel?: string
  scope?: "desk" | "window"
}) {
  const ctx = useOverlayPanelContext()
  const effectiveScope = scopeOverride ?? ctx.scope
  const { container, scopeOwner, waiting } = useOverlayRegion(effectiveScope)
  const panelRef = React.useRef<HTMLElement | null>(null)
  const previousFocusRef = React.useRef<HTMLElement | null>(null)
  const [containerWidth, setContainerWidth] = React.useState<number>(() =>
    container ? container.clientWidth : typeof window !== "undefined" ? window.innerWidth : 1280,
  )

  // Replace any previously open panel in the same scope (one per window, plus desk's own).
  React.useEffect(() => {
    if (!ctx.open) return
    const closeSelf = () => ctx.setOpen(false)
    claimOverlayPanel(scopeOwner, ctx.panelId, closeSelf)
    return () => releaseOverlayPanel(scopeOwner, ctx.panelId)
  }, [ctx.open, ctx.panelId, ctx.setOpen, scopeOwner])

  // Track container width for <=50% width cap and <480px bottom sheet transform.
  React.useLayoutEffect(() => {
    if (!ctx.open) return
    const target = container ?? document.documentElement
    const measure = () => setContainerWidth(target.clientWidth || window.innerWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    return () => observer.disconnect()
  }, [ctx.open, container])

  // Share the panel footprint with the surrounding conversation as it resizes.
  React.useLayoutEffect(() => {
    const panel = panelRef.current
    const layout = container?.closest<HTMLElement>('[data-slot="conversation-layout"]')
    if (!panel || !layout || !container) return
    const sync = () => {
      const area = container.getBoundingClientRect()
      const bounds = panel.getBoundingClientRect()
      const sheet = panel.dataset.side === "bottom"
      layout.style.setProperty("--conversation-overlay-inline", `${sheet ? 0 : area.right - bounds.left}px`)
      layout.style.setProperty("--conversation-overlay-block", `${sheet ? area.bottom - bounds.top : 0}px`)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(panel)
    observer.observe(container)
    return () => {
      observer.disconnect()
      layout.style.removeProperty("--conversation-overlay-inline")
      layout.style.removeProperty("--conversation-overlay-block")
    }
  }, [ctx.open, waiting, container, containerWidth])

  // Focus handling: only take focus when takeFocus=true; restore only if focus remained inside.
  React.useEffect(() => {
    if (!ctx.open) return
    if (ctx.takeFocus) {
      previousFocusRef.current =
        ctx.triggerRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
      const landing = ctx.titleRef.current ?? panelRef.current
      landing?.focus({ preventScroll: true })
    }
    return () => {
      if (!ctx.takeFocus) return
      const active = document.activeElement
      const inside = !active || active === document.body || Boolean(panelRef.current?.contains(active))
      if (inside && previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus({ preventScroll: true })
      }
    }
  }, [ctx.open, ctx.takeFocus, ctx.titleRef, ctx.triggerRef])

  // Escape closes the panel unless a modal Dialog/Sheet is open above it in the same scope.
  React.useEffect(() => {
    if (!ctx.open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      if (hasOpenModalInScope(scopeOwner)) return
      const target = event.target instanceof Node ? event.target : null
      if (scopeOwner && target && !scopeOwner.contains(target) && !panelRef.current?.contains(target)) return
      event.preventDefault()
      ctx.setOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [ctx.open, ctx.setOpen, scopeOwner])

  if (!ctx.open || waiting) return null

  const bottomSheet = containerWidth < 480
  const maxAllowed = Math.max(240, Math.floor(containerWidth * 0.5) - INSET * 2)
  const resolvedWidth = Math.min(OVERLAY_WIDTHS[width], maxAllowed)

  const positionStyle: React.CSSProperties = bottomSheet
    ? {
        position: container ? "absolute" : "fixed",
        left: 8,
        right: 8,
        bottom: 0,
        ...(fullHeight ? { height: "76%" } : {}),
        maxHeight: fullHeight ? "76%" : "62%",
      }
    : {
        position: container ? "absolute" : "fixed",
        top: INSET,
        ...(side === "right" ? { right: INSET } : { left: INSET }),
        width: resolvedWidth,
        maxWidth: `calc(50% - ${INSET * 2}px)`,
        ...(fullHeight ? { height: `calc(100% - ${INSET * 2}px)` } : {}),
        maxHeight: `calc(100% - ${INSET * 2}px)`,
      }

  const panel = (
    <aside
      ref={panelRef}
      tabIndex={-1}
      role="complementary"
      aria-labelledby={ctx.titleId}
      data-slot="overlay-panel-content"
      data-scope={container ? "window" : "desk"}
      data-side={bottomSheet ? "bottom" : side}
      data-width={width}
      className={cn(
        "z-40 flex flex-col overflow-hidden rounded-lg border border-border-raised bg-popover type-body text-popover-foreground shadow-surface-overlay outline-none focus-visible:shadow-none",
        className,
      )}
      style={{ ...positionStyle, ...style }}
      {...props}
    >
      {(onDock || showCloseButton) && (
        <div
          data-slot="overlay-panel-controls"
          className="absolute top-2 right-2 z-10 flex items-center gap-0.5"
        >
          {onDock && (
            <Button variant="ghost" size="icon-xs" aria-label={dockLabel} onClick={onDock}>
              <PanelRightIcon />
            </Button>
          )}
          {showCloseButton && (
            <Button
              variant="ghost"
              size="icon-xs"
              data-slot="overlay-panel-close"
              aria-label="Close panel"
              onClick={() => ctx.setOpen(false)}
            >
              <XIcon />
            </Button>
          )}
        </div>
      )}
      {children}
    </aside>
  )

  return createPortal(panel, container ?? document.body)
}

function OverlayPanelHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="overlay-panel-header"
      className={cn("flex min-h-view-header shrink-0 flex-col justify-center gap-1 border-b border-border px-3 py-1.5 pe-14", className)}
      {...props}
    />
  )
}

function OverlayPanelTitle({ className, id, ...props }: React.ComponentProps<"h2">) {
  const { setTitleId, titleRef } = useOverlayPanelContext()
  const generated = React.useId()
  const titleId = id ?? generated
  React.useLayoutEffect(() => {
    setTitleId(titleId)
    return () => setTitleId(undefined)
  }, [setTitleId, titleId])
  return (
    <h2
      ref={(node) => {
        titleRef.current = node
      }}
      id={titleId}
      tabIndex={-1}
      data-slot="overlay-panel-title"
      className={cn("truncate type-chrome text-foreground outline-none focus-visible:shadow-none", className)}
      {...props}
    />
  )
}

function OverlayPanelDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="overlay-panel-description"
      className={cn("type-label text-muted-foreground", className)}
      {...props}
    />
  )
}

function OverlayPanelActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="overlay-panel-actions"
      className={cn("flex shrink-0 items-center gap-1 pt-1", className)}
      {...props}
    />
  )
}

/** Scrollable body of an OverlayPanel: pinned header/footer stay put, Tab stop when overflowing. */
function OverlayPanelBody({
  flush = false,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Edge-to-edge body without padding (e.g. when hosting a full-bleed Sidebar in narrow mode). */
  flush?: boolean
}) {
  const { titleId } = useOverlayPanelContext()
  const [el, setEl] = React.useState<HTMLDivElement | null>(null)
  const [overflows, setOverflows] = React.useState(false)
  React.useLayoutEffect(() => {
    if (!el) return
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return (
    <div
      ref={setEl}
      data-slot="overlay-panel-body"
      data-overflowing={overflows ? "" : undefined}
      tabIndex={overflows ? 0 : undefined}
      role={overflows ? "region" : undefined}
      aria-labelledby={overflows ? titleId : undefined}
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain outline-none focus-visible:shadow-none",
        flush ? "gap-0 p-0" : "gap-3 px-3.5 py-3",
        className,
      )}
      {...props}
    />
  )
}

function OverlayPanelFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="overlay-panel-footer"
      className={cn("flex shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/30 px-3.5 py-2.5", className)}
      {...props}
    />
  )
}

export {
  OverlayPanel,
  OverlayPanelTrigger,
  OverlayPanelContent,
  OverlayPanelHeader,
  OverlayPanelTitle,
  OverlayPanelDescription,
  OverlayPanelActions,
  OverlayPanelBody,
  OverlayPanelFooter,
  OverlayPanelClose,
}
