/**
 * Following a link to one item (`/o/<kind>/<id>`, ./links.ts): the server says which view opens
 * it with what (GET /api/open/<kind>/<id>), and the desk opens that window in front.
 */
import type { OpenTarget } from "../cite/core/types.ts"
import { openURL, segments } from "../cite/store"
import { ApiError, call } from "../sdk/runtime"
import type { Win } from "../sdk/types"
import { type ItemLink, itemPath, linkFromLocation, routeLink, safeExternal, watchLinkHistory } from "./links"
import { desk } from "./store"

/** Where an item opens: the server's answer (kernel.ItemOpen). */
export interface ItemOpen {
  kind: string
  id: string
  view: string
  args: Record<string, unknown>
  key?: string
  title?: string
  module?: string
  /** No module declares the kind: it opens in the record window. */
  fallback?: boolean
}

/** Where an item opens, as the server says; the record window when the server cannot be asked. */
export async function whereItemOpens(link: ItemLink): Promise<ItemOpen> {
  try {
    return await call<ItemOpen>("GET", `/api/open/${encodeURIComponent(link.kind)}/${encodeURIComponent(link.id)}`)
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) throw err // not a link to an item
    return {
      ...link,
      view: "surface.cite",
      args: { kind: link.kind, id: link.id },
      key: `${link.kind}:${link.id}`,
      fallback: true,
    }
  }
}

/** Opens one item in front: the window its kind opens in, or the record window. */
export async function openItem(link: ItemLink): Promise<Win> {
  const o = await whereItemOpens(link)
  return desk.open(o.view, { args: o.args, key: o.key || undefined, title: o.title || undefined })
}

/** The one reference a text is, as the Cite detector reads it; null when it is not exactly one. */
function detectOne(text: string): ItemLink | null {
  const segs = segments(text)
  const only = segs.length === 1 ? segs[0] : undefined
  return only?.type === "ref" ? { kind: only.kind, id: only.canonical } : null
}

let bootLink = false

/**
 * Whether this page load opens an item its address names (openFromLocation). The desk's home
 * then stays shut: the owner asked for the item, and it must be the window in front.
 */
export const openingLinkOnBoot = () => bootLink

/**
 * On boot: open the item the address names (`/o/<kind>/<id>`, or a legacy `?cite=<ref>`, which
 * becomes `/o/…` in place). The address is replaced, never pushed, so Back and reload stay clean.
 */
export async function openFromLocation(): Promise<void> {
  if (typeof window === "undefined") return
  const { link, replace } = linkFromLocation(window.location, detectOne)
  bootLink = link !== null
  if (replace !== undefined) window.history.replaceState(window.history.state, "", replace)
  if (link) await openItem(link)
}

let listening = false

/**
 * Back and Forward onto a link open its item again, including a page restored from the
 * back/forward cache (watchLinkHistory). Installed once.
 */
export function followLinkHistory() {
  if (listening || typeof window === "undefined") return
  listening = true
  watchLinkHistory(
    window,
    () => window.location.pathname,
    (link) => void openItem(link).catch(() => {}),
  )
}

/**
 * Does what an open target says. A route is followed only when it is a link to one item of this
 * app (`/o/…`, routeLink): it opens in this page and becomes a history entry; any other route is
 * refused, never navigated to. An external address opens as openURL does, http and https only;
 * copy puts the text on the clipboard.
 */
export async function followOpenTarget(t: OpenTarget): Promise<void> {
  switch (t.type) {
    case "route": {
      const link = routeLink(t.to)
      if (!link) {
        console.warn("surface: refused an open target that is not a link to an item of this app", t.to)
        return
      }
      const to = itemPath(link.kind, link.id)
      if (window.location.pathname !== to) window.history.pushState(null, "", to)
      await openItem(link)
      return
    }
    case "external": {
      const href = safeExternal(t.href)
      if (!href) {
        console.warn("surface: refused an open target that is not a web address", t.href)
        return
      }
      openURL(href)
      return
    }
    case "copy":
      await navigator.clipboard?.writeText(t.text)
      return
    case "none":
      return
  }
}
