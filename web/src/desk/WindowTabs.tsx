/**
 * The bar's window tabs: one per open window, each with its own close button. How much of the
 * strip shows is the owner's choice (the live setting surface.window_tabs):
 *
 *   always  every open window has a tab
 *   auto    the bar shows how many windows are open; the tabs appear while the pointer or the
 *           keyboard focus is in them, and fold away again shortly after
 *   never   no tabs: windows are switched from the palette (its Tabs mode)
 *
 * A tab is two controls side by side (focus the window, close it), never a button inside a
 * button, so both are reachable by keyboard and named for a screen reader.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Icon, useSetting } from "../sdk"
import { BarButton } from "./BarButton"
import { act, closeWindow, type DeskWin, useDeskState, viewById, windowTabLabel } from "./store"

export type WindowTabsMode = "always" | "auto" | "never"

const OPEN_AFTER = 120
const FOLD_AFTER = 600

function Tab({ w, active }: { w: DeskWin; active: boolean }) {
  const label = windowTabLabel(w)
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const tab = root.current
    return () => {
      if (!tab?.contains(tab.ownerDocument.activeElement)) return
      const strip = tab.closest("nav")
      queueMicrotask(() => {
        if (strip?.isConnected && !tab.isConnected && tab.ownerDocument.activeElement === tab.ownerDocument.body) {
          focusCurrentTab(strip)
        }
      })
    }
  }, [])
  return (
    <div
      ref={root}
      className={`group/tab relative flex h-7 min-w-0 max-w-44 shrink items-center transition-colors ${
        active
          ? "rounded-t-sm rounded-b-none border-b border-primary bg-accent text-foreground"
          : "rounded-sm bg-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-within:bg-accent/60"
      }`}
      data-task-active={active || undefined}
    >
      <Button
        variant="ghost"
        size="xs"
        className="min-w-0 flex-1 justify-start gap-1.5 bg-transparent pr-6 pl-2 text-inherit hover:bg-transparent hover:text-inherit dark:hover:bg-transparent"
        title={label}
        aria-label={`${label}${w.dirty ? ", unsaved changes" : ""}`}
        aria-current={active ? "true" : undefined}
        onClick={() => void act({ type: "focus", id: w.id })}
        onAuxClick={(e) => {
          if (e.button === 1) void closeWindow(w.id)
        }}
      >
        <Icon
          name={viewById(w.view)?.icon}
          size={13}
          className={active ? "text-foreground" : "text-muted-foreground"}
        />
        <span className="truncate">{label}</span>
      </Button>
      {/* One slot at the tab's end, the same width on every tab, so nothing moves or is cut off
          when it changes: the close button (always on the tab in front; on hover and keyboard
          focus on the others), and the unsaved-work dot when the close button is not showing. */}
      <span className="absolute inset-y-0 right-0.5 flex w-5 items-center justify-center">
        {w.dirty && (
          <span
            aria-hidden
            className="pointer-events-none absolute type-label text-warning group-focus-within/tab:opacity-0 group-hover/tab:opacity-0"
          >
            ●
          </span>
        )}
        <IconButton
          variant="chrome-icon"
          size="icon-xs"
          className={`size-5  focus-visible:opacity-100 group-focus-within/tab:opacity-100 group-hover/tab:opacity-100 ${
            active && !w.dirty ? "" : "opacity-0"
          }`}
          title={`Close ${label}`}
          onClick={(e) => {
            e.stopPropagation()
            void closeWindow(w.id)
          }}
          label={`Close ${label}`}
          icon={<Icon name="x" size={12} />}
        />
      </span>
    </div>
  )
}

function focusCurrentTab(strip: HTMLElement) {
  const tab =
    strip.querySelector<HTMLElement>('[data-task-active="true"] button') ?? strip.querySelector<HTMLElement>("button")
  tab?.focus()
}

export function WindowTabs() {
  const state = useDeskState()
  const setting = useSetting<string>("surface.window_tabs")
  const mode: WindowTabsMode = setting === "auto" || setting === "never" ? setting : "always"
  const [shown, setShown] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = useCallback((on: boolean, after: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setShown(on), after)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  // The folded button had the keyboard focus when the tabs opened: hand it to the tab in front
  // (the button is gone), so the place in the tab order is kept.
  const nav = useRef<HTMLElement>(null)
  const focusTabs = useRef(false)
  useEffect(() => {
    if (!shown || !focusTabs.current) return
    focusTabs.current = false
    if (nav.current) focusCurrentTab(nav.current)
  }, [shown])

  if (mode === "never" || state.wins.length === 0) return null
  const folded = mode === "auto" && !shown
  const n = state.wins.length
  return (
    <nav
      aria-label="Open windows"
      ref={nav}
      data-slot="window-tabs"
      className="ml-1 flex min-w-0 items-center gap-0.5 overflow-hidden"
      data-window-tabs={mode}
      onPointerEnter={mode === "auto" ? () => show(true, OPEN_AFTER) : undefined}
      onPointerLeave={mode === "auto" ? () => show(false, FOLD_AFTER) : undefined}
      onFocus={
        mode === "auto"
          ? (e) => {
              if (folded && e.target instanceof HTMLElement && e.target.closest("button")) focusTabs.current = true
              show(true, 0)
            }
          : undefined
      }
      onBlur={
        mode === "auto"
          ? (e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) show(false, FOLD_AFTER)
            }
          : undefined
      }
    >
      {folded ? (
        <BarButton
          icon="layers"
          label={`${n} ${n === 1 ? "window" : "windows"} open. Show the tabs.`}
          tip="Open windows"
          aria-expanded={false}
          onClick={() => show(true, 0)}
        >
          <span className="tabular-nums">{n}</span>
        </BarButton>
      ) : (
        state.wins.map((w) => <Tab key={w.id} w={w} active={w.id === state.focus} />)
      )}
    </nav>
  )
}
