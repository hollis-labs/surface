import React, { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { app } from "./store"

type Host = { node: HTMLElement; attached: boolean }
type Connect = (id: string, target: HTMLElement) => () => void

// Keep this outside the suspended subtree. Hidden activities detach their
// effects, including beforeunload handlers in the view itself.
export function useDraftReloadGuard(unsaved: boolean) {
  useEffect(() => {
    // Older hosts only report the shared flag. New hosts guard this page locally.
    if (!unsaved || app().page_drafts) return
    const protect = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", protect)
    return () => window.removeEventListener("beforeunload", protect)
  }, [unsaved])
}

/** The tiling projects only the active module. Leaving a slot suspends its
 * view, but only closing the window should discard drafts or pending work. */
export function WindowBodies({
  windows,
  render,
  children,
}: {
  windows: readonly { id: string; dirty?: boolean }[]
  render: (id: string, host?: HTMLElement) => ReactNode
  children: (slot: (id: string) => ReactNode) => ReactNode
}) {
  const targets = useRef(new Map<string, HTMLElement>())
  const [hosts, setHosts] = useState(() => new Map<string, Host>())
  // The server can report unsaved work from another page. Only guard
  // desktop bodies that have actually been mounted in this page.
  useDraftReloadGuard(windows.some((win) => win.dirty && hosts.has(win.id)))
  const connect: Connect = useCallback((id, target) => {
    const node = targets.current.get(id) ?? target.ownerDocument.createElement("div")
    node.className = "contents"
    node.dataset.windowPortal = ""
    targets.current.set(id, node)
    target.appendChild(node)
    // FlexLayout can attach a slot after the desk's own layout effects.
    // Resume only once the real pane is available for focus and measurement.
    setHosts((old) => new Map(old).set(id, { node, attached: true }))
    return () => {
      if (node.parentNode !== target) return
      node.remove()
      setHosts((old) => new Map(old).set(id, { node, attached: false }))
    }
  }, [])
  useEffect(() => {
    const open = new Set(windows.map((win) => win.id))
    for (const id of targets.current.keys()) {
      if (!open.has(id)) targets.current.delete(id)
    }
    setHosts((old) => {
      if (Array.from(old.keys()).every((id) => open.has(id))) return old
      return new Map(Array.from(old).filter(([id]) => open.has(id)))
    })
  }, [windows])

  // React 19.0 and 19.1 have no Activity. Retain their ordinary slot lifecycle.
  if (!React.Activity) return children((id) => render(id))
  return (
    <>
      {children((id) => (
        <WindowSlot id={id} connect={connect} />
      ))}
      {windows.map(({ id }) => {
        const host = hosts.get(id)
        return (
          host &&
          createPortal(
            <React.Activity mode={host.attached ? "visible" : "hidden"}>
              <WindowContent node={host.node}>{render(id, host.node)}</WindowContent>
            </React.Activity>,
            host.node,
            id,
          )
        )
      })}
    </>
  )
}

function WindowSlot({ id, connect }: { id: string; connect: Connect }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (slot.current) return connect(id, slot.current)
  }, [id, connect])
  return <div ref={slot} className="contents" />
}

// Detaching a DOM subtree resets scroll offsets even when React retains the
// view. Only remember panes the user actually scrolled. Weak keys let rows
// and panes go away without a window-lifetime list of detached elements.
function WindowContent({ node, children }: { node: HTMLElement; children: ReactNode }) {
  const offsets = useRef<WeakMap<Element, [number, number]> | null>(null)
  useLayoutEffect(() => {
    const saved = offsets.current
    if (saved) {
      for (const pane of node.querySelectorAll("*")) {
        const position = saved.get(pane)
        if (position) pane.scrollTo({ left: position[0], top: position[1], behavior: "instant" })
      }
    }
    function remember(event: Event) {
      const pane = event.target
      if (!(pane instanceof Element) || !node.isConnected) return
      offsets.current ??= new WeakMap()
      offsets.current.set(pane, [pane.scrollLeft, pane.scrollTop])
    }
    node.addEventListener("scroll", remember, true)
    return () => node.removeEventListener("scroll", remember, true)
  }, [node])
  return children
}
