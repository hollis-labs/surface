/**
 * Cite's one instance for the whole page: the kind registry, the resolver cache, and what
 * "open" does. Detection is ./core; resolution is the app's server (GET /api/cite/...), which
 * asks the module that owns each kind (module.RefKind).
 */
import { useSyncExternalStore } from "react"
import { app, desk } from "../desk/store"
import { call, getSetting } from "../sdk/runtime"
import {
  createDefaultRefRegistry,
  createRefResolverClient,
  detect,
  type KindResolver,
  type Machines,
  parseMachines,
  type RefEntity,
  type RefIdentity,
  type RefResolverClient,
  type RefState,
  type ResolveOutcome,
  type Segment,
} from "./core/index.ts"

export type { RefEntity, RefIdentity, RefState, Segment }

/** A record as /api/cite/record returns it: the preview and the whole text. */
export interface CiteRecord extends RefEntity {
  body?: string
}

/** A kind the app's server resolves (GET /api/cite). */
export interface ServerKind {
  kind: string
  label: string
  module: string
  record?: boolean
}

/** The setting naming the repositories written bare in chat (`app#41`). */
export const REPO_SHORTCUTS_SETTING = "surface.cite_repo_shortcuts"

/** The settings naming the machines files are cited on, and this one. */
export const MACHINES_SETTING = "surface.machines"
export const THIS_MACHINE_SETTING = "surface.this_machine"

let machinesSeen = ["", ""]
let machinesNow = parseMachines()
/** The machines as the settings say now; parsed again only when a setting changed. */
export function machines(): Machines {
  const spec = (getSetting(MACHINES_SETTING) as string | undefined) ?? ""
  const self = (getSetting(THIS_MACHINE_SETTING) as string | undefined) ?? ""
  if (spec !== machinesSeen[0] || self !== machinesSeen[1]) {
    machinesSeen = [spec, self]
    machinesNow = parseMachines(spec, self)
  }
  return machinesNow
}

export const registry = createDefaultRefRegistry({
  repoShortcuts: () => getSetting(REPO_SHORTCUTS_SETTING) as string | undefined,
  machines,
  artifacts: () => ({
    url: getSetting("surface.artifacts_url") as string | undefined,
    previewDomain: getSetting("surface.preview_domain") as string | undefined,
  }),
})

function serverResolver(kind: string): KindResolver {
  return {
    async resolveMany(canonicals) {
      // One id= each: an id may hold a comma (a file name).
      const ids = canonicals.map((c) => `&id=${encodeURIComponent(c)}`).join("")
      const out = await call<{ results: Record<string, RefEntity | null> }>(
        "GET",
        `/api/cite/resolve?kind=${encodeURIComponent(kind)}${ids}`,
      )
      const mapped: Record<string, ResolveOutcome | undefined> = {}
      for (const id of canonicals) {
        const e = out.results[id]
        mapped[id] = e ? { status: "found", entity: e } : { status: "not-found" }
      }
      return mapped
    },
  }
}

// Until the server says which kinds it resolves, none is: chips show what was written.
let client: RefResolverClient = createRefResolverClient({ resolvers: {} })
let kinds = new Map<string, ServerKind>()
let version = 0
const listeners = new Set<() => void>()
const emit = () => {
  version++
  for (const fn of listeners) fn()
}
let unsubscribe = client.subscribe(emit)
let started: Promise<void> | null = null

/** Ask the server what it resolves. Called once when the page is ready; safe to call again. */
export function initCite(): Promise<void> {
  started ??= call<{ kinds: ServerKind[] }>("GET", "/api/cite")
    .then((state) => {
      kinds = new Map(state.kinds.map((k) => [k.kind, k]))
      unsubscribe()
      client.dispose()
      client = createRefResolverClient({
        ttlMs: 300_000,
        notFoundTtlMs: 30_000,
        resolvers: Object.fromEntries(state.kinds.map((k) => [k.kind, serverResolver(k.kind)])),
      })
      unsubscribe = client.subscribe(emit)
      emit()
    })
    .catch(() => {
      started = null
    })
  return started ?? Promise.resolve()
}

/** Whether a kind has a record behind it that this app can look up. */
export const canResolve = (kind: string) => kinds.has(kind)
export const kindLabel = (kind: string) => kinds.get(kind)?.label ?? registry.get(kind)?.label ?? kind

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** The state of one reference; with fetch, asks for it to be looked up. */
export function useRefState(kind: string, canonical: string, fetch: boolean): RefState {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  )
  const state = client.get(kind, canonical)
  if (fetch && state.status === "idle") queueMicrotask(() => client.request([{ kind, canonical }]))
  return state
}

/** Ask for a reference now (the card opened before the chip asked). */
export const requestRef = (ref: RefIdentity) => client.request([{ kind: ref.kind, canonical: ref.canonical }])

/** Text split into plain and reference segments. */
export const segments = (text: string): Segment[] => detect(text, registry)

export const loadRecord = (ref: RefIdentity) =>
  call<CiteRecord>(
    "GET",
    `/api/cite/record?kind=${encodeURIComponent(ref.kind)}&id=${encodeURIComponent(ref.canonical)}`,
  )

const hasCommand = (id: string) => app().commands.some((c) => c.id === id)

/** Open a URL: in the app's Browser when it has one, else in a new tab. */
export function openURL(url: string) {
  if (hasCommand("browser.open"))
    void desk.run("browser.open", { url }).catch(() => window.open(url, "_blank", "noopener"))
  else window.open(url, "_blank", "noopener")
}

/** The record window for a reference (when explicitly popped out into a desk window). */
export const openRecord = (ref: RefIdentity) =>
  desk.open("surface.cite", {
    key: `${ref.kind}:${ref.canonical}`,
    args: { kind: ref.kind, id: ref.canonical },
  })

// ---------- Cite Object Drawer / Panel state ----------
export type CiteDrawerEntry = RefIdentity & { windowId?: string }
let drawerRef: CiteDrawerEntry | null = null
const drawerListeners = new Set<() => void>()
function emitDrawer() {
  for (const fn of drawerListeners) fn()
}

export function openCiteDrawer(ref: RefIdentity, windowId?: string) {
  const inferredWinId =
    windowId ??
    (typeof document !== "undefined"
      ? (document.activeElement?.closest?.("[data-window]")?.getAttribute("data-window") ?? undefined)
      : undefined)
  drawerRef = { kind: ref.kind, canonical: ref.canonical, meta: ref.meta, windowId: inferredWinId }
  if (canResolve(ref.kind)) requestRef(ref)
  emitDrawer()
}

export function closeCiteDrawer() {
  if (!drawerRef) return
  drawerRef = null
  emitDrawer()
}

export function useCiteDrawer(): CiteDrawerEntry | null {
  return useSyncExternalStore(
    (fn) => {
      drawerListeners.add(fn)
      return () => drawerListeners.delete(fn)
    },
    () => drawerRef,
  )
}

/**
 * View a reference: opens the reference in the Cite Object Drawer / Panel so the user stays
 * in context without spawning or switching windows.
 */
export function openCite(ref: RefIdentity, windowId?: string) {
  openCiteDrawer(ref, windowId)
}
