/**
 * Per-view sidebar persistence (open/hidden state and width in px), kept as behaviour outside the
 * registry component so modules share one storage convention (docs/taste.md §6).
 */
import { useCallback, useState } from "react"

export interface SidebarPreference {
  open: boolean
  sizePx?: number
}

const KEY_PREFIX = "surface.sidebar."

export function readSidebarPreference(viewId: string, defaults: SidebarPreference = { open: true }): SidebarPreference {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${viewId}`)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<SidebarPreference>
    return {
      open: typeof parsed.open === "boolean" ? parsed.open : defaults.open,
      sizePx:
        typeof parsed.sizePx === "number" && Number.isFinite(parsed.sizePx) && parsed.sizePx > 0
          ? parsed.sizePx
          : defaults.sizePx,
    }
  } catch {
    return defaults
  }
}

export function writeSidebarPreference(viewId: string, pref: SidebarPreference): void {
  try {
    localStorage.setItem(`${KEY_PREFIX}${viewId}`, JSON.stringify(pref))
  } catch {
    // Private mode or unavailable storage: keep in-memory state only.
  }
}

export function useSidebarState(viewId: string, defaults: SidebarPreference = { open: true }) {
  const [state, setState] = useState<SidebarPreference>(() => readSidebarPreference(viewId, defaults))

  const setOpen = useCallback(
    (open: boolean) => {
      setState((prev) => {
        const next = { ...prev, open }
        writeSidebarPreference(viewId, next)
        return next
      })
    },
    [viewId],
  )

  const setSizePx = useCallback(
    (sizePx: number) => {
      setState((prev) => {
        if (prev.sizePx === sizePx) return prev
        const next = { ...prev, sizePx }
        writeSidebarPreference(viewId, next)
        return next
      })
    },
    [viewId],
  )

  return {
    open: state.open,
    sizePx: state.sizePx,
    setOpen,
    setSizePx,
    toggle: useCallback(() => setOpen(!state.open), [setOpen, state.open]),
  }
}
