/**
 * Unsent input (desk rule 7): the page tells the server when the owner has typed something not yet
 * sent, in a window or in the agent panel, so a delegate's change to that window is held instead of
 * replacing it, and an agent's open does not take the focus from the panel. Any text field holding
 * text counts. The report is sent only when it changes, and cleared when the field empties or the
 * window goes.
 */
import React, { type RefObject, useEffect, useRef } from "react"
import { deskState, setComposing, setInlineDraft } from "./store"

const fields =
  'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"], [contenteditable="true"]'

function hasText(root: HTMLElement): boolean {
  for (const el of root.querySelectorAll<HTMLElement>(fields)) {
    const v = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.textContent
    if (v && v.trim() !== "") return true
  }
  return false
}

// Registry copies and the page can be bundled independently. Observe the
// field's boolean marker, never its text. Watch removals only while a changed
// field exists (commit, Escape, or a view removing the editor altogether).
function watchInlineDrafts(root: HTMLElement, id: string) {
  const observer = new MutationObserver(sync)
  let last: boolean | undefined
  function sync() {
    const changed = !!root.querySelector("[data-inline-draft]")
    if (changed === last) return
    last = changed
    setInlineDraft(id, changed)
    observer.observe(root, { subtree: true, attributeFilter: ["data-inline-draft"], childList: changed })
  }
  sync()
  return () => {
    // Flush a final keystroke before Activity disconnects the view. Its DOM
    // and protection survive until resume or the desk removes the window.
    sync()
    observer.disconnect()
  }
}

/** Reports whether the element's fields hold unsent text: for window id, or the panel when id is "". */
export function useComposing(ref: RefObject<HTMLElement | null>, id: string) {
  const suspended = useRef(false)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const stopInline = id ? watchInlineDrafts(root, id) : undefined
    let last = suspended.current
    let timer = 0
    let poll = 0
    const report = (now: boolean, resume = false) => {
      if (now === last && !resume) return
      last = now
      setComposing(id, now)
      // While text waits, look again now and then: a field emptied by the view (a message sent)
      // fires no input event.
      window.clearInterval(poll)
      if (now) poll = window.setInterval(() => report(hasText(root)), 3000)
    }
    // The agent composer can restore unsent text on initial mount.
    if (last || !id) report(hasText(root), last)
    const check = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = 0
        report(hasText(root))
      }, 250)
    }
    const events = ["input", "keyup", "submit", "focusout", "click"] as const
    for (const e of events) root.addEventListener(e, check, true)
    return () => {
      stopInline?.()
      for (const e of events) root.removeEventListener(e, check, true)
      window.clearTimeout(timer)
      window.clearInterval(poll)
      // Activity also cleans up effects when hiding an open window. Flush
      // input still in the debounce interval and reconcile it on resume.
      if (id && React.Activity != null && deskState().wins.some((w) => w.id === id)) {
        suspended.current = timer ? hasText(root) : last
        if (suspended.current !== last) setComposing(id, suspended.current)
      } else {
        suspended.current = false
        if (last) setComposing(id, false)
      }
    }
  }, [ref, id])
}
