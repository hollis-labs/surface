/**
 * Cite's one instance for the whole page: the kind registry, the resolver cache, and what
 * "open" does. Detection is ./core; resolution is the app's server (GET /api/cite/...), which
 * asks the module that owns each kind (module.RefKind).
 */
import { useSyncExternalStore } from "react"
import { app, desk } from "../desk/store"
import { call, getSetting, onEvent } from "../sdk/runtime"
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
import { type CiteSegment, citeSegments } from "./remark.ts"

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

/**
 * The Cite config file's values (GET /api/cite's config; the file is named by the setting
 * surface.cite_config_file and shared across apps): the repositories written bare in chat, the
 * machines, the artifacts service and its preview domain. Loaded with the kinds, and again when
 * the server says the file changed ("cite.config").
 */
export interface CiteConfig {
  repo_shortcuts?: string[] | null
  machines?: Record<string, string[] | null> | null
  artifacts_url?: string
  storage_machine?: string
  preview_domain?: string
}

let config: CiteConfig = {}
let configJSON = "{}"
let configVersion = 0
const configListeners = new Set<() => void>()
/** The Cite config as last loaded. */
export const citeConfig = (): CiteConfig => config

function setConfig(next: CiteConfig) {
  const json = JSON.stringify(next)
  if (json === configJSON) return
  config = next
  configJSON = json
  configVersion++
  for (const fn of configListeners) fn()
}

/** A number that changes when the Cite config does: text already drawn is read again then. */
export function useCiteConfigVersion(): number {
  return useSyncExternalStore(
    (fn) => {
      configListeners.add(fn)
      return () => configListeners.delete(fn)
    },
    () => configVersion,
    () => configVersion,
  )
}

/** The setting naming this app's machine (it differs per app, so it is not in the file). */
export const THIS_MACHINE_SETTING = "surface.this_machine"

/** The machines as `name=alias|alias, …`, as parseMachines reads them. */
function machineSpec(c: CiteConfig): string {
  return Object.entries(c.machines ?? {})
    .map(([name, aliases]) => (aliases?.length ? `${name}=${aliases.join("|")}` : name))
    .join(", ")
}

let machinesSeen: [CiteConfig, string] = [config, ""]
let machinesNow = parseMachines()
/** The machines as the config and the setting say now; parsed again only when either changed. */
export function machines(): Machines {
  const self = (getSetting(THIS_MACHINE_SETTING) as string | undefined) ?? ""
  if (config !== machinesSeen[0] || self !== machinesSeen[1]) {
    machinesSeen = [config, self]
    machinesNow = parseMachines(machineSpec(config), self)
  }
  return machinesNow
}

export const citeKindOptions = {
  repoShortcuts: () => config.repo_shortcuts ?? undefined,
  machines,
  artifacts: () => ({ url: config.artifacts_url, previewDomain: config.preview_domain }),
}
export const registry = createDefaultRefRegistry(citeKindOptions)

/** Scanners changed with the selected composition; redraw already mounted text. */
export function citeKindsChanged() {
  configVersion++
  for (const fn of configListeners) fn()
}

function serverResolver(kind: string): KindResolver {
  return {
    async resolveMany(canonicals, { signal }) {
      // One id= each: an id may hold a comma (a file name).
      const ids = canonicals.map((c) => `&id=${encodeURIComponent(c)}`).join("")
      const out = await call<{ results: Record<string, RefEntity | null> }>(
        "GET",
        `/api/cite/resolve?kind=${encodeURIComponent(kind)}${ids}`,
        undefined,
        { signal },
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

/** 10-minute in-memory TTL for both Cite preview lookups and full record fetches. */
export const CITE_CACHE_TTL_MS = 10 * 60 * 1000

const recordCache = new Map<string, { record: CiteRecord; fetchedAt: number }>()
const recordInFlight = new Map<string, Promise<CiteRecord>>()
const recordCacheKey = (ref: Pick<RefIdentity, "kind" | "canonical">) => `${ref.kind}:${ref.canonical}`

/** Return a fresh cached CiteRecord when within the 10-minute TTL window. */
export function getCachedRecord(
  ref: Pick<RefIdentity, "kind" | "canonical">,
  now = Date.now(),
): CiteRecord | undefined {
  const key = recordCacheKey(ref)
  const entry = recordCache.get(key)
  if (!entry) return undefined
  if (now - entry.fetchedAt >= CITE_CACHE_TTL_MS) {
    recordCache.delete(key)
    return undefined
  }
  return entry.record
}

/** Clear all cached full Cite records (e.g. on config reload or tests). */
export function clearCiteRecordCache() {
  recordCache.clear()
  recordInFlight.clear()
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
let generation = 0

/** Ask the server what it resolves. Called once when the page is ready; safe to call again. */
export function initCite(reload = false): Promise<void> {
  if (!reload && started) return started
  if (reload) clearCiteRecordCache()
  const current = ++generation
  started = call<{ kinds: ServerKind[]; config?: CiteConfig }>("GET", "/api/cite")
    .then((state) => {
      if (current !== generation) return
      setConfig(state.config ?? {})
      kinds = new Map(state.kinds.map((k) => [k.kind, k]))
      unsubscribe()
      client.dispose()
      client = createRefResolverClient({
        ttlMs: CITE_CACHE_TTL_MS,
        notFoundTtlMs: 30_000,
        resolvers: Object.fromEntries(state.kinds.map((k) => [k.kind, serverResolver(k.kind)])),
      })
      unsubscribe = client.subscribe(emit)
      emit()
    })
    .catch(() => {
      if (current === generation) started = null
    })
  return started ?? Promise.resolve()
}

/** Page-owned event subscription; removed on unmount, including pending async loads. */
export function watchCiteConfig(): () => void {
  let live = true
  const remove = onEvent("cite.config", () => {
    void initCite(true)
  })
  return () => {
    if (!live) return
    live = false
    remove()
    generation++
    started = null
    clearCiteRecordCache()
    unsubscribe()
    client.dispose()
    client = createRefResolverClient({ resolvers: {} })
    unsubscribe = client.subscribe(emit)
    kinds = new Map()
    setConfig({})
    emit()
  }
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
  const current = client
  if (fetch && state.status === "idle")
    queueMicrotask(() => {
      if (client === current) current.request([{ kind, canonical }])
    })
  return state
}

/** Ask for a reference now (the card opened before the chip asked). */
export const requestRef = (ref: RefIdentity) => client.request([{ kind: ref.kind, canonical: ref.canonical }])

/** Bypass the 10-minute preview TTL cache for one reference and fetch fresh metadata. */
export function refreshRef(ref: RefIdentity) {
  client.invalidate(ref.kind, ref.canonical)
  if (client.get(ref.kind, ref.canonical).status === "idle") {
    client.request([{ kind: ref.kind, canonical: ref.canonical }])
  }
}

/** Text split into plain and reference segments. */
export const segments = (text: string): Segment[] => detect(text, registry)

/**
 * Plain text (a draft, an owner's sent message) in segments exactly as a rendered message reads it
 * (./remark.ts citeSegments): a bare ULID is a chip only once it resolves, and a code span that is
 * wholly one reference is a chip.
 */
export const citeTextSegments = (text: string): CiteSegment[] => citeSegments(text, registry, { machines })

/**
 * For references that are chips only once they resolve: whether each has resolved to a record. It
 * asks for the ones not looked up yet, and redraws as answers come.
 */
export function useFoundRefs(refs: readonly RefIdentity[]): (kind: string, canonical: string) => boolean {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  )
  const current = client
  const ask = refs.filter((r) => canResolve(r.kind) && current.get(r.kind, r.canonical).status === "idle")
  if (ask.length)
    queueMicrotask(() => {
      if (client === current) current.request(ask.map((r) => ({ kind: r.kind, canonical: r.canonical })))
    })
  return (kind, canonical) => canResolve(kind) && current.get(kind, canonical).status === "found"
}

export function loadRecord(
  ref: RefIdentity,
  options?: { forceRefresh?: boolean; bypassCache?: boolean },
): Promise<CiteRecord> {
  const key = recordCacheKey(ref)
  const force = Boolean(options?.forceRefresh || options?.bypassCache)
  if (!force) {
    const cached = getCachedRecord(ref)
    if (cached) return Promise.resolve(cached)
    const pending = recordInFlight.get(key)
    if (pending) return pending
  }
  const req = call<CiteRecord>(
    "GET",
    `/api/cite/record?kind=${encodeURIComponent(ref.kind)}&id=${encodeURIComponent(ref.canonical)}`,
  )
    .then((rec) => {
      recordCache.set(key, { record: rec, fetchedAt: Date.now() })
      return rec
    })
    .finally(() => {
      if (recordInFlight.get(key) === req) recordInFlight.delete(key)
    })
  recordInFlight.set(key, req)
  return req
}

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

/**
 * Open the thing a reference stands for: where it lives when it has an address, else the app's own
 * view of it (the entity's open command), else its record window.
 */
export function openReference(
  ref: RefIdentity,
  entity?: { url?: string; open?: { command: string; args?: Record<string, unknown> } },
  url?: string,
) {
  const target = url ?? entity?.url
  if (target) return openURL(target)
  if (entity?.open?.command && hasCommand(entity.open.command)) {
    void desk.run(entity.open.command, entity.open.args ?? {}).catch(() => openRecord(ref))
    return
  }
  void openRecord(ref)
}

// ---------- Cite Object Drawer / Panel state ----------
export type CiteDrawerEntry = RefIdentity & { windowId?: string }
let drawerRef: CiteDrawerEntry | null = null
const drawerListeners = new Set<() => void>()
function emitDrawer() {
  for (const fn of drawerListeners) fn()
}

/** What had focus when the drawer opened (the chip), so closing it gives focus back there. */
let drawerOpener: HTMLElement | null = null
/** Counts opens and closes, so a late focus return never acts after a record has opened again. */
let drawerGeneration = 0

/** Open the drawer for a reference. `opener` is the element focus returns to when it closes (the chip). */
export function openCiteDrawer(ref: RefIdentity, windowId?: string, opener?: HTMLElement | null) {
  const inferredWinId =
    windowId ??
    (typeof document !== "undefined"
      ? (document.activeElement?.closest?.("[data-window]")?.getAttribute("data-window") ?? undefined)
      : undefined)
  drawerRef = { kind: ref.kind, canonical: ref.canonical, meta: ref.meta, windowId: inferredWinId }
  drawerGeneration++
  drawerOpener =
    opener ??
    (typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null)
  if (canResolve(ref.kind)) requestRef(ref)
  emitDrawer()
}

export function closeCiteDrawer() {
  if (!drawerRef) return
  drawerRef = null
  const opener = drawerOpener
  drawerOpener = null
  emitDrawer()
  // After the panel has gone (and restored focus as it does), put focus back on the opener. A card that
  // was open as the record closed can take focus again a moment later as it closes, so look once more
  // shortly after: only while no record has opened since, only when focus went to the page or into one
  // of those closing cards, and never once the reader has moved on (a key, a click, focus elsewhere).
  if (opener && typeof window !== "undefined") {
    const gen = ++drawerGeneration
    const closing = new Set(document.querySelectorAll('[data-slot="hover-card-content"]'))
    const timers: number[] = []
    let live = true
    const stop = () => {
      live = false
      for (const t of timers) window.clearTimeout(t)
      document.removeEventListener("keydown", stop, true)
      document.removeEventListener("pointerdown", stop, true)
      document.removeEventListener("focusin", moved, true)
    }
    const inClosingCard = (el: Element) => {
      const card = el.closest?.('[data-slot="hover-card-content"]')
      return Boolean(card && closing.has(card))
    }
    function moved(e: FocusEvent) {
      const to = e.target
      if (to instanceof Element && to !== opener && !inClosingCard(to)) stop()
    }
    const back = () => {
      if (!live || gen !== drawerGeneration || drawerRef || !opener.isConnected) return stop()
      const at = document.activeElement
      const astray = !at || at === document.body || inClosingCard(at)
      if (astray && at !== opener) opener.focus()
    }
    // From now: the close's own key (Escape) has already passed the document, so any key, click or
    // focus elsewhere from here on is the reader moving on.
    document.addEventListener("keydown", stop, true)
    document.addEventListener("pointerdown", stop, true)
    document.addEventListener("focusin", moved, true)
    window.requestAnimationFrame(() => {
      if (!live) return
      if (gen !== drawerGeneration || drawerRef) return stop()
      if (opener.isConnected && document.activeElement !== opener) opener.focus()
      timers.push(window.setTimeout(back, 120), window.setTimeout(back, 300), window.setTimeout(stop, 320))
    })
  }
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
