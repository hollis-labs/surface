/**
 * Links to one item: `/o/<kind>/<id>`. Pure: no network and no window, so the shapes are tested
 * on their own (links.test.ts). Following a link is ./openLink.ts.
 *
 * The kind is a dotted lower-case kind ("notes.note"), the id is anything (a note's path holds
 * slashes): both are escaped whole, and a path written with its slashes unescaped reads the same.
 * The server says where an item opens (GET /api/open/<kind>/<id>, module.Kind).
 */
import type { OpenTarget } from "../cite/core/types.ts"

/** One item, as a link names it. */
export interface ItemLink {
  kind: string
  id: string
}

/** Where a link to one item starts. */
export const ITEM_PREFIX = "/o/"

const kindRe = /^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/

/** Whether s can name a kind (module.ValidRefKind). */
export const validKind = (s: string) => s.length <= 64 && kindRe.test(s)

/** The path of a link to one item: `/o/<kind>/<id>`, both escaped. */
export const itemPath = (kind: string, id: string) =>
  `${ITEM_PREFIX}${encodeURIComponent(kind)}/${encodeURIComponent(id)}`

/** The whole link to one item, on this app's origin. */
export const itemURL = (origin: string, kind: string, id: string) =>
  `${origin.replace(/\/+$/, "")}${itemPath(kind, id)}`

/** Where a reference's open action goes for an item: its link, followed in the app. */
export const itemTarget = (kind: string, id: string): OpenTarget => ({ type: "route", to: itemPath(kind, id) })

const decode = (s: string): string | null => {
  try {
    return decodeURIComponent(s)
  } catch {
    return null
  }
}

/** The item a path names (`/o/<kind>/<id>`), or null when it names none. */
export function parseItemPath(pathname: string): ItemLink | null {
  if (!pathname.startsWith(ITEM_PREFIX)) return null
  const rest = pathname.slice(ITEM_PREFIX.length)
  const slash = rest.indexOf("/")
  if (slash <= 0) return null
  const kind = decode(rest.slice(0, slash))
  const id = decode(rest.slice(slash + 1))
  if (!kind || !validKind(kind) || !id?.trim()) return null
  return { kind, id }
}

/**
 * How a reference to an object is written (formatObjectRef): the kind's prefix, then the id.
 * Torque's kinds have none: their ids are their own reference, found by the detector.
 */
export const REF_PREFIXES: Readonly<Record<string, string>> = {
  "ops.workstream": "ops:",
  "torque.task": "",
  "torque.epic": "",
  "torque.plan": "",
  "torque.project": "",
  "torque.sprint": "",
  "registry.record": "registry:",
  "work.item": "work:",
  "notes.note": "notes:",
  "drafts.draft": "drafts:",
  "design.job": "design:",
  "align.proposal": "align:",
  "align.droppad": "droppad:",
  "tracker.list": "tracker:",
  "tracker.item": "tracker.item:",
}

/** Finds the one reference a text is, if it is exactly one (the Cite detector). */
export type DetectOne = (text: string) => ItemLink | null

const prefixed = Object.entries(REF_PREFIXES)
  .filter(([, p]) => p)
  .sort((a, b) => b[1].length - a[1].length)

/**
 * The item a reference names, as the legacy `?cite=<ref>` link wrote it (formatObjectRef): a
 * known prefix ("notes:ideas/a.md"), `<kind>:<id>` ("files.file:…"), or a reference the
 * detector knows ("T-123", a path). Null when it names none.
 */
export function parseCiteRef(ref: string, detect?: DetectOne): ItemLink | null {
  const r = ref.trim()
  if (!r) return null
  for (const [kind, prefix] of prefixed) {
    if (r.startsWith(prefix) && r.length > prefix.length) return { kind, id: r.slice(prefix.length) }
  }
  const m = /^([a-z][a-z0-9]*(?:\.[a-z0-9]+)+):(.+)$/.exec(r)
  if (m && validKind(m[1])) return { kind: m[1], id: m[2] }
  return detect?.(r) ?? null
}

/**
 * What the page's address asks for on boot: the item to open, and the address to put in its
 * place without a new history entry (a legacy `?cite=` link becomes `/o/…`; a `?cite=` that
 * names nothing is dropped). `replace` is absent when the address stays as it is.
 */
export function linkFromLocation(
  loc: { pathname: string; search: string; hash?: string },
  detect?: DetectOne,
): { link: ItemLink | null; replace?: string } {
  const fromPath = parseItemPath(loc.pathname)
  if (fromPath) return { link: fromPath }
  const q = new URLSearchParams(loc.search)
  const cite = q.get("cite")
  if (cite === null) return { link: null }
  const link = parseCiteRef(cite, detect)
  if (link) return { link, replace: itemPath(link.kind, link.id) }
  q.delete("cite")
  const rest = q.toString()
  return { link: null, replace: `${loc.pathname}${rest ? `?${rest}` : ""}${loc.hash ?? ""}` }
}

/**
 * What Copy link puts on the clipboard for an object: the link to it in this app
 * (`<origin>/o/<kind>/<id>`). A web address is its own link. With no origin (not in a page), the
 * path alone.
 */
export function copyLinkFor(obj: { kind: string; id: string; url?: string }, origin?: string): string {
  if (obj.kind === "url") return obj.url || obj.id
  // An id written as a whole reference ("<kind>:<id>") is the id after it.
  const id = obj.id.startsWith(`${obj.kind}:`) ? obj.id.slice(obj.kind.length + 1) : obj.id
  return origin ? itemURL(origin, obj.kind, id) : itemPath(obj.kind, id)
}
