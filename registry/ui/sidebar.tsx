import * as React from "react"
import { cn } from "cn"
import { ArrowLeftIcon, PanelLeftIcon, PanelRightIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import {
  OverlayPanel,
  OverlayPanelBody,
  OverlayPanelContent,
  OverlayPanelHeader,
  OverlayPanelTitle,
} from "@/components/ui/overlay-panel"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"

/**
 * Shared resizable, hideable Sidebar built on ResizablePanelGroup (no second resize engine) and
 * OverlayPanel (for narrow="overlay"). Remembered width/open state belongs in a caller hook
 * (e.g. useSidebarState in @hollis-labs/surface-page/sdk), never inside the registry component.
 */

export type SidebarWidth = "sm" | "md" | "lg" | "peek"

const SIDEBAR_PRESETS: Record<SidebarWidth, { defaultPx: number; minPx: number; max: number | string }> = {
  sm: { defaultPx: 208, minPx: 176, max: "50%" },
  md: { defaultPx: 264, minPx: 176, max: "50%" },
  lg: { defaultPx: 288, minPx: 176, max: "50%" },
  peek: { defaultPx: 360, minPx: 320, max: 440 },
}

interface SidebarLayoutContextValue {
  side: "left" | "right"
  open: boolean
  isNarrow: boolean
  toggle: () => void
  shortcut?: string
}

const SidebarLayoutContext = React.createContext<SidebarLayoutContextValue | null>(null)

function SidebarHandle({ className, ...props }: React.ComponentProps<typeof ResizableHandle>) {
  return <ResizableHandle data-slot="sidebar-handle" className={className} {...props} />
}

function SidebarToggle({
  side,
  open,
  onToggle,
  label,
  shortcut,
  className,
}: {
  side?: "left" | "right"
  open?: boolean
  onToggle?: () => void
  label?: string
  shortcut?: string
  className?: string
}) {
  const ctx = React.useContext(SidebarLayoutContext)
  const resolvedSide = side ?? ctx?.side ?? "left"
  const resolvedOpen = open ?? ctx?.open ?? false
  const resolvedToggle = onToggle ?? ctx?.toggle ?? (() => {})
  const resolvedShortcut = shortcut ?? ctx?.shortcut

  const Icon = resolvedSide === "right" ? PanelRightIcon : PanelLeftIcon
  const defaultLabel = resolvedOpen
    ? `Hide ${resolvedSide === "right" ? "peek" : "sidebar"}`
    : `Show ${resolvedSide === "right" ? "peek" : "sidebar"}`

  return (
    <IconButton
      variant="chrome-icon"
      size="icon-xs"
      label={label ?? defaultLabel}
      shortcut={resolvedShortcut}
      aria-expanded={resolvedOpen}
      onClick={resolvedToggle}
      icon={<Icon />}
      className={className}
    />
  )
}

function Sidebar({
  className,
  label = "Sidebar",
  surface = "sidebar",
  ...props
}: React.ComponentProps<"aside"> & {
  label?: string
  /** "sidebar" uses --sidebar (--card); "peek" sits on --background so inset wells step down cleanly. */
  surface?: "sidebar" | "peek"
}) {
  return (
    <aside
      aria-label={label}
      data-slot="sidebar"
      data-surface={surface}
      className={cn(
        "flex h-full min-h-0 w-full flex-col",
        surface === "peek" ? "bg-background text-foreground" : "bg-sidebar text-sidebar-foreground",
        className,
      )}
      {...props}
    />
  )
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-header"
      className={cn("flex min-h-view-header shrink-0 items-center gap-1 border-b border-sidebar-border px-2", className)}
      {...props}
    />
  )
}

function SidebarPeekHeader({
  eyebrow,
  title,
  meta,
  actions,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  eyebrow?: React.ReactNode
  title?: React.ReactNode
  meta?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div
      data-slot="sidebar-peek-header"
      className={cn("flex shrink-0 flex-col gap-1 border-b border-border px-4 py-3", className)}
      {...props}
    >
      {(eyebrow || actions) && (
        <div className="flex items-center justify-between gap-2 type-label text-muted-foreground">
          <span className="min-w-0 truncate">{eyebrow}</span>
          {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
        </div>
      )}
      {title && <h2 className="type-title text-foreground wrap-break-word">{title}</h2>}
      {meta && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 type-label text-muted-foreground">{meta}</div>
      )}
    </div>
  )
}

function SidebarBody({
  className,
  flush = false,
  inset,
  ...props
}: React.ComponentProps<"div"> & {
  /** Omit default p-1.5 inset when children provide their own pane padding. */
  flush?: boolean
  /** Shared body inset preset: "default" (p-1.5 for sidebar lists), "peek" (p-4 for right-hand peeks), "none" (flush). */
  inset?: "default" | "peek" | "none"
}) {
  const resolved = inset ?? (flush ? "none" : "default")
  return (
    <div
      data-slot="sidebar-body"
      data-inset={resolved}
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain",
        resolved === "default" && "px-1.5 py-1",
        resolved === "peek" && "p-4",
        className,
      )}
      {...props}
    />
  )
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-footer"
      className={cn("shrink-0", className)}
      {...props}
    />
  )
}

function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-group"
      className={cn(
        "mt-1 flex flex-col gap-0 border-t border-border/80 pt-1 pb-0.5 first:mt-0 first:border-t-0 first:pt-0 last:pb-0",
        className,
      )}
      {...props}
    />
  )
}

/** Sticky group heading inside a scrolling sidebar list. Optional `onToggle` makes it a collapsible division trigger. */
function SidebarGroupLabel({
  className,
  count,
  collapsible = false,
  expanded = true,
  onToggle,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Optional right-aligned tabular count (e.g. division member count). */
  count?: React.ReactNode
  collapsible?: boolean
  expanded?: boolean
  onToggle?: () => void
}) {
  if (collapsible && onToggle) {
    return (
      <button
        type="button"
        data-slot="sidebar-group-label"
        aria-expanded={expanded}
        onClick={onToggle}
        className={cn(
          "sticky top-0 z-10 flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm bg-sidebar/95 px-2 py-0.5 text-left type-label type-eyebrow text-muted-foreground backdrop-blur-xs transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {count !== undefined && <span className="shrink-0 font-mono tabular-nums">{count}</span>}
      </button>
    )
  }
  return (
    <div
      data-slot="sidebar-group-label"
      className={cn(
        "sticky top-0 z-10 flex items-center justify-between gap-2 bg-sidebar/95 px-2 py-0.5 type-label type-eyebrow text-muted-foreground backdrop-blur-xs",
        className,
      )}
      {...props}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined && <span className="shrink-0 font-mono tabular-nums">{count}</span>}
    </div>
  )
}

/** Indented quiet subheading inside a SidebarGroup (e.g. a Cell inside a Division). */
function SidebarSubgroupLabel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-subgroup-label"
      className={cn("flex min-h-5 items-center gap-2 pr-1.5 pl-[2.125rem] type-label text-muted-foreground", className)}
      {...props}
    />
  )
}

// Let a mounted panel own the drag. Feeding its persisted width straight back
// into defaultSize re-registers the panel mid-gesture. Reopen at the latest size.
function SidebarPanel({ defaultSize, ...props }: React.ComponentProps<typeof ResizablePanel>) {
  const [initialSize] = React.useState(defaultSize)
  return <ResizablePanel {...props} defaultSize={initialSize} />
}

/** Stack navigation is transient. Keep the wide preference in useSidebarState. */
function useSidebarStack(initialPage: "list" | "detail" = "list") {
  const [page, setPage] = React.useState(initialPage)
  const [isNarrow, setIsNarrow] = React.useState(false)
  const [revealed, setRevealed] = React.useState(false)
  // Search and a focused list can reveal a closed desktop pane for this visit.
  // Only an explicit desktop toggle changes the user's stored preference.
  const revealList = React.useCallback(() => {
    setPage("list")
    if (!isNarrow) setRevealed(true)
  }, [isNarrow])
  const toggleProps = ({ open, setOpen }: { open: boolean; setOpen: (next: boolean) => void }) => ({
    open: isNarrow ? page === "list" : open || revealed,
    onToggle: () => {
      if (isNarrow) setPage(page === "list" ? "detail" : "list")
      else {
        setRevealed(false)
        setOpen(!(open || revealed))
      }
    },
  })
  return { page, setPage, isNarrow, setIsNarrow, revealList, toggleProps, revealed, setRevealed }
}

function SidebarLayout({
  side = "left",
  width = "md",
  minWidth,
  maxWidth,
  open: controlledOpen,
  defaultOpen = true,
  onOpenChange,
  sizePx,
  onSizeChange,
  stack,
  narrow = stack ? "stack" : "overlay",
  narrowBelow = 640,
  sidebarTitle = "Sidebar",
  sidebar,
  backLabel,
  shortcut = false,
  collapsedHandle = true,
  className,
  children,
}: {
  side?: "left" | "right"
  width?: SidebarWidth
  minWidth?: number
  maxWidth?: number | string
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  sizePx?: number
  onSizeChange?: (px: number) => void
  /** Behavior below narrowBelow container width: "overlay" (OverlayPanel) or "stack" (list -> detail + Back). */
  narrow?: "overlay" | "stack"
  /** Separate the active stacked page from the wide sidebar preference. Implies narrow="stack". */
  stack?: ReturnType<typeof useSidebarStack>
  narrowBelow?: number
  sidebarTitle?: string
  sidebar: React.ReactNode
  backLabel?: string
  /** Bind Ctrl/Cmd+B inside this layout to toggle the sidebar. */
  shortcut?: boolean
  /** Leave a slim edge handle with a reopen control when hidden on desktop (docs/taste.md §6). */
  collapsedHandle?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [controlledOpen, onOpenChange],
  )

  const list = React.useRef<HTMLDivElement>(null)
  const setRevealed = stack?.setRevealed
  const layoutRef = React.useRef<HTMLDivElement | null>(null)
  const measuredGroupWidth = React.useRef<number | undefined>(undefined)
  const [containerWidth, setContainerWidth] = React.useState<number>(1024)
  const [narrowOverlayOpen, setNarrowOverlayOpen] = React.useState(false)
  const wasNarrowRef = React.useRef(false)

  React.useLayoutEffect(() => {
    const el = layoutRef.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth || 1024
      setContainerWidth(w)
      const nowNarrow = w < narrowBelow
      if (nowNarrow && !wasNarrowRef.current && narrow === "overlay") {
        // Never auto-cover narrow content with an overlay sidebar on load or resize down.
        setNarrowOverlayOpen(false)
      }
      // Read focus before switching panes. Once hidden, the active element
      // may already have fallen back to the document body.
      if (narrow === "stack" && nowNarrow !== wasNarrowRef.current) {
        setRevealed?.(!nowNarrow && !open && !!list.current?.contains(el.ownerDocument.activeElement))
      }
      wasNarrowRef.current = nowNarrow
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [narrow, narrowBelow, open, setRevealed])

  const isNarrow = containerWidth < narrowBelow
  const stacked = narrow === "stack" && isNarrow
  const setPage = stack?.setPage
  const setIsNarrow = stack?.setIsNarrow
  React.useLayoutEffect(() => setIsNarrow?.(stacked), [stacked, setIsNarrow])
  // A controlled host can close the list without going through our toggle.
  // Do not let a search while already open override that later choice.
  React.useLayoutEffect(() => {
    if (open && stack?.revealed) setRevealed?.(false)
  }, [open, stack?.revealed, setRevealed])
  const wideOpen = open || (narrow === "stack" && !!stack?.revealed)
  const listOpen = stacked && stack ? stack.page === "list" : wideOpen
  const effectiveOpen = isNarrow && narrow === "overlay" ? narrowOverlayOpen : listOpen
  const setEffectiveOpen = React.useCallback(
    (next: boolean) => {
      if (isNarrow && narrow === "overlay") {
        setNarrowOverlayOpen(next)
      } else if (stacked && setPage) {
        setPage(next ? "list" : "detail")
      } else {
        setRevealed?.(false)
        setOpen(next)
      }
    },
    [isNarrow, narrow, setOpen, stacked, setPage, setRevealed],
  )
  const toggle = React.useCallback(() => setEffectiveOpen(!effectiveOpen), [effectiveOpen, setEffectiveOpen])

  React.useEffect(() => {
    if (!shortcut) return
    const el = layoutRef.current
    if (!el) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "b") {
        if (event.target instanceof Node && !el.contains(event.target)) return
        event.preventDefault()
        toggle()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [shortcut, toggle])

  const ctxValue = React.useMemo<SidebarLayoutContextValue>(
    () => ({
      side,
      open: effectiveOpen,
      isNarrow,
      toggle,
      shortcut: shortcut ? "⌘B" : undefined,
    }),
    [side, effectiveOpen, isNarrow, toggle, shortcut],
  )

  const preset = SIDEBAR_PRESETS[width]
  const resolvedMin = minWidth ?? preset.minPx
  const resolvedMax = maxWidth ?? preset.max
  const resolvedDefault = Math.max(resolvedMin, sizePx ?? preset.defaultPx)

  // Keep the same panels through a stack transition. A focused control can
  // be a footer, a draft input or an unselected row. Selection cannot tell us
  // which one it was. Let the browser retain that node and its scroll position.
  const detail = React.useRef<HTMLDivElement>(null)
  const returnTo = React.useRef<HTMLElement | null>(null)
  const owned = React.useRef<HTMLElement | null>(null)
  const remember = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target
    if (!event.currentTarget.contains(target)) return
    owned.current = target
    if (list.current?.contains(target)) {
      returnTo.current = target
      if (!stacked) setPage?.("list")
    } else if (detail.current?.contains(target) && !stacked) {
      setPage?.("detail")
    }
  }

  React.useLayoutEffect(() => {
    const root = layoutRef.current
    const previous = owned.current
    if (!root || !previous || narrow !== "stack") return
    const active = root.ownerDocument.activeElement
    if (active !== previous && active !== root.ownerDocument.body) return
    if (previous.isConnected && previous.getClientRects().length) {
      previous.scrollIntoView({ block: "nearest", inline: "nearest" })
      return
    }
    const toList = stacked && listOpen
    const pane = toList ? list.current : detail.current
    if (!pane) return
    const row = toList ? returnTo.current : null
    const available = (el: HTMLElement) => el.getClientRects().length > 0 && !el.matches(":disabled") && !el.closest("[inert]")
    const entry = pane.querySelector<HTMLElement>("[data-sidebar-entry]")
    const target = (row && pane.contains(row) && available(row) && row) ||
      (entry && available(entry) && entry) ||
      Array.from(pane.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
        .find((el) => el.tabIndex >= 0 && available(el)) || pane
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [narrow, stacked, listOpen])

  if (isNarrow && narrow === "overlay") {
    return (
      <SidebarLayoutContext.Provider value={ctxValue}>
        <div
          ref={layoutRef}
          data-slot="sidebar-layout"
          data-side={side}
          data-narrow="overlay"
          className={cn("relative flex h-full min-h-0 w-full flex-col overflow-hidden", className)}
        >
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
          <OverlayPanel open={narrowOverlayOpen} onOpenChange={setNarrowOverlayOpen}>
            <OverlayPanelContent side={side} width={width === "peek" ? "md" : "sm"}>
              <OverlayPanelHeader>
                <OverlayPanelTitle>{sidebarTitle}</OverlayPanelTitle>
              </OverlayPanelHeader>
              <OverlayPanelBody flush>{sidebar}</OverlayPanelBody>
            </OverlayPanelContent>
          </OverlayPanel>
        </div>
      </SidebarLayoutContext.Provider>
    )
  }

  const sidebarPanel = (
    <SidebarPanel
      id={`sidebar-${side}`}
      elementRef={list}
      hidden={!listOpen}
      tabIndex={narrow === "stack" ? -1 : undefined}
      defaultSize={resolvedDefault}
      minSize={resolvedMin}
      maxSize={resolvedMax}
      groupResizeBehavior="preserve-pixel-size"
      onResize={(panelSize, _id, previousPanelSize) => {
        const width = layoutRef.current?.clientWidth
        const sameWidth = width === measuredGroupWidth.current
        measuredGroupWidth.current = width
        // The group can temporarily clamp its sidebar during a window resize.
        // Remember changes made within a stable group, such as dragging its divider.
        if (!stacked && wideOpen && width && previousPanelSize && sameWidth && panelSize.inPixels > 0) {
          onSizeChange?.(Math.round(panelSize.inPixels))
        }
      }}
      // A hidden stack page has no anchor. Browser re-anchoring on Back
      // otherwise shifts the list even when the focused row is still in view.
      className={cn("flex min-h-0 flex-col overflow-hidden", narrow === "stack" && "[&_[data-slot=sidebar-body]]:[overflow-anchor:none]")}
    >
      {sidebar}
    </SidebarPanel>
  )

  const mainPanel = (
    <ResizablePanel id="sidebar-main" elementRef={detail} hidden={stacked && listOpen} tabIndex={narrow === "stack" ? -1 : undefined} minSize="40%" className="flex min-h-0 flex-col overflow-hidden">
      {stacked && !listOpen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2.5 py-1.5">
          <Button variant="ghost" size="xs" onClick={() => setEffectiveOpen(true)}>
            <ArrowLeftIcon />
            {backLabel ?? sidebarTitle}
          </Button>
        </div>
      )}
      {children}
    </ResizablePanel>
  )

  const collapsedRail = collapsedHandle ? (
    <div
      data-slot="sidebar-collapsed-handle"
      data-side={side}
      className={cn(
        "flex shrink-0 flex-col items-center bg-sidebar py-1.5 px-0.5",
        side === "left" ? "border-r border-sidebar-border" : "border-l border-sidebar-border",
      )}
    >
      <SidebarToggle
        side={side}
        open={false}
        onToggle={() => setOpen(true)}
        label={`Show ${sidebarTitle}`}
        shortcut={shortcut ? "⌘B" : undefined}
      />
    </div>
  ) : null

  return (
    <SidebarLayoutContext.Provider value={ctxValue}>
      <div
        ref={layoutRef}
        data-slot="sidebar-layout"
        data-side={side}
        data-open={listOpen ? "true" : "false"}
        data-narrow={stacked ? "stack" : undefined}
        onFocusCapture={narrow === "stack" ? remember : undefined}
        onBlurCapture={narrow === "stack" ? (e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) owned.current = null
        } : undefined}
        className={cn("flex h-full min-h-0 w-full overflow-hidden", className)}
      >
        {!stacked && !wideOpen && side === "left" && collapsedRail}
        <ResizablePanelGroup orientation="horizontal" disabled={stacked || (narrow === "stack" && !wideOpen)}>
          {(wideOpen || narrow === "stack") && side === "left" && sidebarPanel}
          {!stacked && wideOpen && side === "left" && <SidebarHandle aria-label={`Resize ${sidebarTitle}`} />}
          {mainPanel}
          {!stacked && wideOpen && side === "right" && <SidebarHandle aria-label={`Resize ${sidebarTitle}`} />}
          {(wideOpen || narrow === "stack") && side === "right" && sidebarPanel}
        </ResizablePanelGroup>
        {!stacked && !wideOpen && side === "right" && collapsedRail}
      </div>
    </SidebarLayoutContext.Provider>
  )
}

export {
  useSidebarStack,
  SidebarLayout,
  Sidebar,
  SidebarHeader,
  SidebarPeekHeader,
  SidebarBody,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarSubgroupLabel,
  SidebarHandle,
  SidebarToggle,
}
