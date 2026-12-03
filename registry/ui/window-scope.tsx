import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

type Entry = { element: HTMLElement; modal: boolean; owner: React.RefObject<HTMLElement | null> }
type ScopeState = { entries: Entry[]; inert: Map<HTMLElement, boolean> }
const scopes = new WeakMap<HTMLElement, ScopeState>()

type ActivePanel = { id: symbol; close: () => void }
const activePanels = new WeakMap<object, ActivePanel>()
const DESK_SCOPE_KEY = {}

/** Claim the single OverlayPanel slot for a scope (window container or desk); replaces any prior panel. */
function claimOverlayPanel(scopeNode: HTMLElement | null, id: symbol, close: () => void) {
  const key = scopeNode ?? DESK_SCOPE_KEY
  const prev = activePanels.get(key)
  if (prev && prev.id !== id) prev.close()
  activePanels.set(key, { id, close })
}

function releaseOverlayPanel(scopeNode: HTMLElement | null, id: symbol) {
  const key = scopeNode ?? DESK_SCOPE_KEY
  const prev = activePanels.get(key)
  if (prev?.id === id) activePanels.delete(key)
}

function hasOpenModalInScope(scopeNode: HTMLElement | null): boolean {
  if (!scopeNode) return false
  const state = scopes.get(scopeNode)
  return Boolean(state?.entries.some((entry) => entry.modal && scopeNode.contains(entry.element)))
}

function reconcile(container: HTMLElement, state: ScopeState) {
  for (const [element, original] of state.inert) element.inert = original
  state.inert.clear()
  const entries = state.entries.filter(entry => container.contains(entry.element))
  let modalIndex = -1
  for (let index = entries.length - 1; index >= 0; index--) {
    if (entries[index].modal) { modalIndex = index; break }
  }
  if (modalIndex < 0) return
  // The last mounted modal wins even when several roots open in one React commit.
  // Nonmodal overlays above it remain usable; lower portals and owner background do not.
  const protectedElements = entries.slice(modalIndex).map(entry => entry.element)
  for (const element of protectedElements) {
    let branch: HTMLElement = element
    while (branch !== container && container.contains(branch)) {
      const parent = branch.parentElement
      if (!parent) break
      for (const sibling of parent.children) {
        if (!(sibling instanceof HTMLElement) || sibling === branch || sibling.hasAttribute("data-scope-scrim") || protectedElements.some(popup => sibling.contains(popup))) continue
        if (!state.inert.has(sibling)) state.inert.set(sibling, sibling.inert)
        sibling.inert = true
      }
      branch = parent
    }
  }
}
const WindowContext = React.createContext<HTMLElement | null>(null)
const WindowScopeMountedContext = React.createContext<boolean>(false)
const OverlayRegionContext = React.createContext<{
  region: HTMLElement | null
  setRegion: (el: HTMLElement | null) => void
}>({ region: null, setRegion: () => {} })

const OverlayContext = React.createContext<{
  container: HTMLElement | null
  modal: boolean
  restoreFocus: React.RefObject<boolean>
  popupRef: React.RefObject<HTMLElement | null>
  returnTarget: React.RefObject<HTMLElement | null>
}>({ container: null, modal: true, restoreFocus: { current: true }, popupRef: { current: null }, returnTarget: { current: null } })

/** Portal and focus boundary belonging to one window body. */
function WindowScope({ container, children }: { container: HTMLElement | null; children: React.ReactNode }) {
  const [region, setRegion] = React.useState<HTMLElement | null>(null)
  React.useLayoutEffect(() => {
    if (!container) return
    const previous = container.style.position
    if (getComputedStyle(container).position === "static") container.style.position = "relative"
    return () => { container.style.position = previous }
  }, [container])
  const regionCtx = React.useMemo(() => ({ region, setRegion }), [region])
  return (
    <WindowScopeMountedContext.Provider value={true}>
      <WindowContext.Provider value={container}>
        <OverlayRegionContext.Provider value={regionCtx}>{children}</OverlayRegionContext.Provider>
      </WindowContext.Provider>
    </WindowScopeMountedContext.Provider>
  )
}

/**
 * Marks the content region an OverlayPanel may cover inside a window, keeping the view's header,
 * toolbar, and composer unobstructed (docs/taste.md §6). One per window.
 */
function OverlayRegion({ className, ref, ...props }: React.ComponentProps<"div">) {
  const { setRegion } = React.useContext(OverlayRegionContext)
  const merged = React.useCallback(
    (node: HTMLDivElement | null) => {
      setRegion(node)
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref, setRegion],
  )
  return (
    <div
      ref={merged}
      data-slot="overlay-region"
      data-overlay-region=""
      className={cn("relative min-h-0 flex-1", className)}
      {...props}
    />
  )
}

/** Returns the active overlay region (or enclosing WindowScope container) for OverlayPanel. */
function useOverlayRegion(scope?: "desk" | "window") {
  const inWindowScope = React.useContext(WindowScopeMountedContext)
  const windowContainer = React.useContext(WindowContext)
  const { region } = React.useContext(OverlayRegionContext)
  if (scope === "desk") return { container: null as HTMLElement | null, scopeOwner: null as HTMLElement | null, waiting: false }
  if (scope === "window" && !inWindowScope) {
    throw new Error("A window OverlayPanel requires WindowScope")
  }
  const container = region ?? windowContainer
  return { container, scopeOwner: windowContainer ?? region, waiting: scope === "window" && !container }
}

function ScopedOverlayRoot({ scope, modal = true, onOpenChange, ...props }: DialogPrimitive.Root.Props & { scope?: "desk" | "window" }) {
  const restoreFocus = React.useRef(true)
  const popupRef = React.useRef<HTMLElement | null>(null)
  const returnTarget = React.useRef<HTMLElement | null>(null)
  const owner = React.useContext(WindowContext)
  const container = scope === "desk" ? null : owner
  React.useEffect(() => {
    if (!container) return
    const rememberFocus = () => { restoreFocus.current = !!popupRef.current?.contains(document.activeElement) }
    document.addEventListener("focusin", rememberFocus)
    return () => document.removeEventListener("focusin", rememberFocus)
  }, [container])
  if (scope === "window" && !container) throw new Error("A window overlay requires WindowScope with a mounted container")
  return <OverlayContext.Provider value={{ container, modal: modal !== false, restoreFocus, popupRef, returnTarget }}>
    <DialogPrimitive.Root {...props} modal={container ? false : modal} disablePointerDismissal={container ? true : props.disablePointerDismissal} onOpenChange={(open, details) => {
      const target = details.event?.target
      if (!open && container && details.reason === "escape-key") {
        const top = scopes.get(container)?.entries.at(-1)?.element
        if ((target instanceof Node && !container.contains(target)) || (top && top !== popupRef.current)) {
          details.cancel()
          details.allowPropagation()
          return
        }
      }
      if (open) returnTarget.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (!open) restoreFocus.current = !container || !!popupRef.current?.contains(document.activeElement)
      onOpenChange?.(open, details)
    }} />
  </OverlayContext.Provider>
}

/** One modal stack owns inert state for a window. Base UI owns state and focus restoration. */
function useOverlayBoundary(scope?: "desk" | "window", forwardedRef?: React.Ref<HTMLDivElement>) {
  const context = React.useContext(OverlayContext)
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const popup = React.useMemo(() => (node: HTMLDivElement | null) => {
    setElement(node)
    context.popupRef.current = node
    const cleanup = typeof forwardedRef === "function" ? forwardedRef(node) : undefined
    if (forwardedRef && typeof forwardedRef !== "function") forwardedRef.current = node
    return () => {
      if (cleanup) cleanup()
      else if (typeof forwardedRef === "function") forwardedRef(null)
      else if (forwardedRef) forwardedRef.current = null
      context.popupRef.current = null
      setElement(null)
    }
  }, [forwardedRef, context.popupRef])
  React.useLayoutEffect(() => {
    const { container, modal } = context
    if (!container || !element) return
    const state = scopes.get(container) ?? { entries: [], inert: new Map<HTMLElement, boolean>() }
    scopes.set(container, state)
    const entry = { element, modal, owner: context.popupRef }
    state.entries.push(entry)
    reconcile(container, state)
    return () => {
      state.entries = state.entries.filter(candidate => candidate !== entry)
      reconcile(container, state)
      if (!state.entries.length) scopes.delete(container)
    }
  }, [context.container, context.modal, element])
  if (scope && (scope === "window") !== !!context.container) throw new Error("Overlay content scope must match its root scope")
  const finalFocus = () => {
    if (!context.restoreFocus.current) return false
    const state = context.container && scopes.get(context.container)
    if (state && context.container) {
      // Retire the closing popup before choosing a target: its trigger may be in the
      // still-inert owner body while a lower popup remains open.
      state.entries = state.entries.filter(entry => entry.owner !== context.popupRef)
      reconcile(context.container, state)
      const remaining = state.entries.at(-1)?.element
      if (remaining) {
        const target = context.returnTarget.current
        if (target?.isConnected && remaining.contains(target) && !target.closest("[inert]")) return target
        return [...remaining.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]')].find(candidate => candidate.getClientRects().length > 0 && !candidate.closest("[inert]")) ?? remaining
      }
    }
    return true
  }
  return { ...context, popup, finalFocus }
}
export {
  WindowScope,
  OverlayRegion,
  ScopedOverlayRoot,
  useOverlayBoundary,
  useOverlayRegion,
  claimOverlayPanel,
  releaseOverlayPanel,
  hasOpenModalInScope,
}
