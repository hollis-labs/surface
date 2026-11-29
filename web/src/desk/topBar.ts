/**
 * The top bar's mode (the live setting surface.top_bar) and whether it shows right now.
 *
 *   show  the bar is docked: it has its own row
 *   auto  the bar floats out of sight and slides in while the pointer is at the top edge, and
 *         stays while the pointer is in it or a menu opened from it is open
 *   hide  the bar floats out of sight until the owner brings it back
 *
 * The shortcut (the page command bar.toggle) switches between shown and hidden, and goes back to
 * whichever hidden mode was last in use. On a narrow screen the bar always shows: it holds the
 * only window switcher there.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { useSetting } from "../sdk"
import { setSetting } from "../sdk/runtime"

export type TopBarMode = "show" | "auto" | "hide"

const SETTING = "surface.top_bar"
const LAST_HIDDEN = "surface.bar.hidden_mode"
/** Long enough that crossing the edge on the way out of the page does not open the bar. */
const OPEN_AFTER = 150
const CLOSE_AFTER = 500

function barElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="app-frame-bar"]')
}

/** The bar is in use: the pointer is in it, or one of its menus is open. Where the keyboard focus
 * rests does not count: closing a menu leaves the focus on its button, and the bar must still go
 * once the pointer has left. (A hidden bar is inert, so the focus does not stay in it.) */
function inUse(): boolean {
  const bar = barElement()
  if (!bar) return false
  return bar.matches(":hover") || !!bar.querySelector('[aria-expanded="true"]')
}

export function useTopBar(narrow: boolean) {
  const setting = useSetting<string>(SETTING)
  const mode: TopBarMode = narrow ? "show" : setting === "auto" || setting === "hide" ? setting : "show"
  const [peek, setPeek] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const closing = useRef(false)
  const stay = useCallback(() => {
    clearTimeout(timer.current)
    closing.current = false
  }, [])
  const enter = useCallback(() => {
    stay()
    timer.current = setTimeout(() => setPeek(true), OPEN_AFTER)
  }, [stay])
  const leave = useCallback(() => {
    if (closing.current) return
    closing.current = true
    const check = () => {
      if (inUse()) {
        timer.current = setTimeout(check, CLOSE_AFTER)
        return
      }
      closing.current = false
      setPeek(false)
    }
    timer.current = setTimeout(check, CLOSE_AFTER)
  }, [])

  // Leaving auto (to show or to hide) forgets the peek.
  useEffect(() => {
    if (mode !== "auto") {
      stay()
      setPeek(false)
    }
  }, [mode, stay])
  useEffect(() => () => clearTimeout(timer.current), [])

  // While the bar is peeking, where the pointer is decides: in the bar it stays, below it (or off
  // the page) it starts the way out. The pointer's position is followed, not the bar's enter and
  // leave events: the bar slides in under a pointer that is standing still, which enters nothing.
  const shown = mode === "show" || (mode === "auto" && peek)
  useEffect(() => {
    if (mode !== "auto" || !peek) return
    const onMove = (e: PointerEvent) => {
      const bar = barElement()
      if (!bar) return
      if (e.clientY <= bar.getBoundingClientRect().bottom + 4) stay()
      else leave()
    }
    const root = document.documentElement
    document.addEventListener("pointermove", onMove)
    root.addEventListener("pointerleave", leave)
    return () => {
      document.removeEventListener("pointermove", onMove)
      root.removeEventListener("pointerleave", leave)
    }
  }, [mode, peek, leave, stay])

  const toggle = useCallback(() => {
    if (narrow) return
    if (mode === "show") {
      let last: string | null = null
      try {
        last = localStorage.getItem(LAST_HIDDEN)
      } catch {
        /* no storage: fall back to auto */
      }
      void setSetting(SETTING, last === "hide" ? "hide" : "auto").catch(() => {})
      return
    }
    try {
      localStorage.setItem(LAST_HIDDEN, mode)
    } catch {
      /* no storage */
    }
    void setSetting(SETTING, "show").catch(() => {})
  }, [mode, narrow])

  // Leaving the edge before the bar opened: it does not open.
  const cancel = useCallback(() => {
    if (!peek) stay()
  }, [peek, stay])
  return { mode, floating: mode !== "show", shown, enter, leave, toggle, cancel }
}
