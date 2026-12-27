/**
 * Actions a module adds to every reference's card and record, after Open and Copy link: "Send to…",
 * "Add to context". A module registers one (registerCiteAction, in its overlay or view) and the page
 * draws it for each reference it applies to, in the hover card and the record's header alike, by
 * keyboard as well as pointer. Draw it as the others are, an icon alone with its name as the tooltip
 * and the accessible name: the registry's IconButton (variant "chrome-icon", size "icon-xs"), or one
 * as a menu's trigger.
 */
import { type ReactNode, useSyncExternalStore } from "react"
import type { RefEntity, RefIdentity } from "./core/index.ts"

export interface CiteActionContext {
  ref: RefIdentity
  /** What the reference stands for, when it has been read. */
  entity?: RefEntity
  /** Where the thing lives, when it has an address. */
  url?: string
  /** The reference as text to paste into a message (its prefixed form). */
  text: string
  /** Where the action is drawn: the hover card, or the record's header. */
  place: "card" | "record"
  /** Close the hover card (the action opened something of its own). */
  close: () => void
}

export interface CiteAction {
  /** Unique: a second registration with the same id replaces the first. */
  id: string
  /** Nothing (null) for a reference the action does not apply to. */
  render: (ctx: CiteActionContext) => ReactNode
}

let actions: CiteAction[] = []
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

/** Add an action to every reference's card and record; returns its removal. */
export function registerCiteAction(action: CiteAction): () => void {
  actions = [...actions.filter((a) => a.id !== action.id), action]
  emit()
  return () => {
    const before = actions.length
    actions = actions.filter((a) => a !== action)
    if (actions.length !== before) emit()
  }
}

/** The registered actions, in order of registration. */
export function citeActions(): readonly CiteAction[] {
  return actions
}

export function useCiteActions(): readonly CiteAction[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => actions,
    () => actions,
  )
}
