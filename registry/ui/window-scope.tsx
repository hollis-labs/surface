import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"

const inertLeases = new WeakMap<HTMLElement, { count: number; original: boolean }>()

const WindowContext = React.createContext<HTMLElement | null>(null)
const OverlayContext = React.createContext<{ container: HTMLElement | null; modal: boolean; restoreFocus: React.RefObject<boolean> }>({ container: null, modal: true, restoreFocus: { current: true } })

/** Portal and focus boundary belonging to one window body. */
function WindowScope({ container, children }: { container: HTMLElement | null; children: React.ReactNode }) {
  React.useLayoutEffect(() => {
    if (!container) return
    const previous = container.style.position
    if (getComputedStyle(container).position === "static") container.style.position = "relative"
    return () => { container.style.position = previous }
  }, [container])
  return <WindowContext.Provider value={container}>{children}</WindowContext.Provider>
}

function ScopedOverlayRoot({ scope, modal = true, onOpenChange, ...props }: DialogPrimitive.Root.Props & { scope?: "desk" | "window" }) {
  const restoreFocus = React.useRef(true)
  const owner = React.useContext(WindowContext)
  const container = scope === "desk" ? null : owner
  if (scope === "window" && !container) throw new Error("A window overlay requires WindowScope with a mounted container")
  return <OverlayContext.Provider value={{ container, modal: modal !== false, restoreFocus }}>
    <DialogPrimitive.Root {...props} modal={container ? false : modal} disablePointerDismissal={container ? true : props.disablePointerDismissal} onOpenChange={(open, details) => {
      const target = details.event?.target
      if (!open && container && details.reason === "escape-key" && target instanceof Node && !container.contains(target)) {
        details.cancel()
        details.allowPropagation()
        return
      }
      if (!open) restoreFocus.current = !container || container.contains(document.activeElement)
      onOpenChange?.(open, details)
    }} />
  </OverlayContext.Provider>
}

/** Inert only this owner's background. Base UI continues to own dialog state/focus restoration. */
function useOverlayBoundary(scope?: "desk" | "window") {
  const context = React.useContext(OverlayContext)
  const [element, popup] = React.useState<HTMLDivElement | null>(null)
  React.useLayoutEffect(() => {
    const { container, modal } = context
    if (!container || !modal || !element) return
    const changed: HTMLElement[] = []
    // Walk upward so both sibling popup portals and the owner's ordinary body are blocked.
    let branch: HTMLElement = element
    while (branch !== container && container.contains(branch)) {
      const parent = branch.parentElement
      if (!parent) break
      for (const sibling of parent.children) {
        if (sibling === branch || !(sibling instanceof HTMLElement) || sibling.hasAttribute("data-scope-scrim")) continue
        const lease = inertLeases.get(sibling) ?? { count: 0, original: sibling.inert }
        lease.count += 1
        inertLeases.set(sibling, lease)
        changed.push(sibling)
        sibling.inert = true
      }
      branch = parent
    }
    return () => {
      for (const element of changed) {
        const lease = inertLeases.get(element)
        if (lease && --lease.count === 0) { element.inert = lease.original; inertLeases.delete(element) }
      }
    }
  }, [context.container, context.modal, element])
  if (scope && (scope === "window") !== !!context.container) throw new Error("Overlay content scope must match its root scope")
  return { ...context, popup }
}
export { WindowScope, ScopedOverlayRoot, useOverlayBoundary }
