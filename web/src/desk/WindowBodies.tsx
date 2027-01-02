import React, { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

type Host = { node: HTMLElement; attached: boolean }
type Connect = (id: string, target: HTMLElement) => () => void

/** The tiling projects only the active module. Leaving a slot suspends its
 * view, but only closing the window should discard drafts or pending work. */
export function WindowBodies({
  windows,
  render,
  children,
}: {
  windows: readonly { id: string }[]
  render: (id: string, host?: HTMLElement) => ReactNode
  children: (slot: (id: string) => ReactNode) => ReactNode
}) {
  const targets = useRef(new Map<string, HTMLElement>())
  const [hosts, setHosts] = useState(() => new Map<string, Host>())
  const connect: Connect = useCallback((id, target) => {
    const node = targets.current.get(id) ?? target.ownerDocument.createElement("div")
    node.className = "contents"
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
            <React.Activity mode={host.attached ? "visible" : "hidden"}>{render(id, host.node)}</React.Activity>,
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
