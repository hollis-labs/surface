import { type KeyboardEvent, type MouseEvent, useRef } from "react"

/**
 * A preview can replace the control under a double-click or transfer focus from Confirm to Undo.
 * Match the original gesture, never lock the card. Only transitions that move focus to another
 * actionable control need protectFocus. Navigation, typing and pointer input end key protection.
 */
export function usePressGuard() {
  const pointer = useRef<{ button: HTMLButtonElement; x: number; y: number; time: number } | null>(null)
  const key = useRef<string | null>(null)
  const transferred = useRef<{ key: string; time: number } | null>(null)
  return {
    protectFocus: () => {
      if (key.current) transferred.current = { key: key.current, time: performance.now() }
    },
    guard: {
      onPointerDownCapture: () => {
        key.current = null
        transferred.current = null
      },
      onClickCapture: (e: MouseEvent) => {
        if (!e.detail) return // keyboard or assistive technology
        const last = pointer.current
        pointer.current = null
        const button = (e.target as Element).closest("button")
        if (!button) return
        // The browser may restart the click count if the original target was unmounted.
        if (
          last &&
          !last.button.isConnected &&
          e.timeStamp - last.time < 500 &&
          Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5
        ) {
          e.preventDefault()
          e.stopPropagation()
          return
        }
        pointer.current = { button, x: e.clientX, y: e.clientY, time: e.timeStamp }
      },
      onKeyDownCapture: (e: KeyboardEvent) => {
        pointer.current = null
        const last = transferred.current
        const activation = e.key === "Enter" || e.key === " "
        key.current = activation ? e.key : null
        if (
          last &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.altKey &&
          e.key === last.key &&
          (e.repeat || performance.now() - last.time < 500)
        ) {
          e.preventDefault()
          e.stopPropagation()
          return
        }
        transferred.current = null
      },
    },
  }
}
