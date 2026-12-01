/**
 * The desk menu's live state: the page's default groups and placement (used when the app declares
 * no menu), the groups and items modules register, the app's metadata, and the person's own
 * arrangement from the menu manager (the setting surface.nav_config, stored in the app's database).
 * The assembly itself is appMenu.ts.
 *
 * Modules and plugins can register navigation groups (`registerNavGroup`) and place views or
 * commands into any group (`registerNavItem`) up to 3 levels deep with explicit `order` weights.
 */
import { useSyncExternalStore } from "react"
import { allSettings, call, getSetting, onEvent, setSetting } from "../sdk/runtime"
import type { AppMeta } from "../sdk/types"
import {
  asDeltas,
  buildMenuTree,
  emptyDeltas,
  type MenuInput,
  type MenuModel,
  type MenuView,
  NAV_CONFIG_VERSION,
  type NavConfigOverride,
  type NavGroupDef,
  type NavItemDef,
  type NavTreeNode,
  resolveBaseMenu,
  resolveMenu,
} from "./appMenu"
import { MENU_PINS } from "./menuPins"

export {
  groupDepth,
  MAX_NAV_DEPTH,
  type NavConfigOverride,
  type NavGroupDef,
  type NavItemDef,
  type NavTreeNode,
  TOP_LEVEL,
} from "./appMenu"

/** Views the desk menu offers on its own, after the app's entries: Settings and Layouts. */
export const PAGE_MENU_VIEWS = ["surface.settings", "surface.layouts"]

export const NAV_SETTING_KEY = "surface.nav_config"
export const DEV_MODE_KEY = "surface.developer_mode"
/** Set in a browser once its own arrangement (from before it was stored on the server) has been sent there. */
const MIGRATED_KEY = "surface.nav_config.migrated"

/** Default 3-level nav group hierarchy for Surface Desk. */
export const DEFAULT_NAV_GROUPS: NavGroupDef[] = [
  // Level 1: Top-level domain groups
  { id: "workspace", title: "Workspace & Planning", icon: "target", order: 10 },
  { id: "knowledge", title: "Knowledge & Authoring", icon: "notebook-pen", order: 20 },
  { id: "operations", title: "Operations & Fleet", icon: "radar", order: 30 },
  { id: "previews", title: "Components & Previews", icon: "swatch-book", order: 35 },
  { id: "system", title: "System & Inspector", icon: "terminal", order: 40 },

  // Level 2 subgroups
  { id: "workspace.delivery", title: "Projects & Triage", icon: "inbox", parentId: "workspace", order: 20 },
  { id: "knowledge.research", title: "Research & Files", icon: "compass", parentId: "knowledge", order: 20 },
  { id: "operations.design", title: "Design & Visuals", icon: "palette", parentId: "operations", order: 20 },
  { id: "system.agent", title: "Agent & Diagnostics", icon: "scan-eye", parentId: "system", order: 20 },

  // Level 3 subgroups
  { id: "system.agent.ui", title: "UI & Golden Samples", icon: "swatch-book", parentId: "system.agent", order: 30 },
]

/** Default placement of module views into the 3-level hierarchy. */
export const DEFAULT_VIEW_PLACEMENT: Record<string, { groupId: string; order: number }> = {
  // Workspace & Planning (Level 1)
  work: { groupId: "workspace", order: 10 },
  align: { groupId: "workspace", order: 15 },
  trackers: { groupId: "workspace", order: 18 },
  "work.content": { groupId: "workspace", order: 20 },
  "work.writer": { groupId: "workspace", order: 30 },
  // Workspace -> Projects & Triage (Level 2)
  projects: { groupId: "workspace.delivery", order: 10 },
  inbox: { groupId: "workspace.delivery", order: 20 },

  // Knowledge & Authoring (Level 1)
  notes: { groupId: "knowledge", order: 10 },
  drafts: { groupId: "knowledge", order: 20 },
  scratch: { groupId: "knowledge", order: 30 },
  frag: { groupId: "knowledge", order: 40 },
  // Knowledge -> Research & Files (Level 2)
  files: { groupId: "knowledge.research", order: 10 },
  reader: { groupId: "knowledge.research", order: 20 },
  browser: { groupId: "knowledge.research", order: 30 },

  // Operations & Fleet (Level 1)
  ops: { groupId: "operations", order: 10 },
  usage: { groupId: "operations", order: 15 },
  tether: { groupId: "operations", order: 20 },
  registry: { groupId: "operations", order: 30 },
  // Operations -> Design & Visuals (Level 2)
  design: { groupId: "operations.design", order: 10 },
  diagram: { groupId: "operations.design", order: 20 },
  viewer: { groupId: "operations.design", order: 30 },

  // Components & Previews (Top-level Level 1 for immediate access)
  "surface.gallery": { groupId: "previews", order: 10 },
  "surface.workflows": { groupId: "previews", order: 20 },
  "surface.cards": { groupId: "previews", order: 30 },

  // System & Inspector (Level 1)
  terminal: { groupId: "system", order: 10 },
  assist: { groupId: "system", order: 20 },
  "surface.settings": { groupId: "system", order: 30 },
  "surface.layouts": { groupId: "system", order: 40 },
  // System -> Agent & Diagnostics (Level 2)
  "surface.activity": { groupId: "system.agent", order: 10 },
  "surface.context": { groupId: "system.agent", order: 20 },
  "surface.marks": { groupId: "system.agent", order: 40 },
}

let meta: AppMeta | null = null
const moduleGroups = new Map<string, NavGroupDef>()
const moduleItems = new Map<string, NavItemDef>()
/** The person's arrangement while its save is in flight: shown at once, dropped when the server answers. */
let pending: { value: NavConfigOverride | null } | null = null
let version = 0
const listeners = new Set<() => void>()

function emit() {
  version++
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

// The arrangement or developer mode changed (here, in another window or another browser): redraw.
onEvent("config.changed", (ev) => {
  const key = (ev.data as { key?: string } | null)?.key
  if (key !== NAV_SETTING_KEY && key !== DEV_MODE_KEY) return
  if (key === NAV_SETTING_KEY) {
    pending = null
    cacheOverride(asOverride(getSetting(NAV_SETTING_KEY)))
  }
  emit()
})

/** The app's metadata (the generated `meta`), handed over by mountPage. */
export function setAppMeta(next: AppMeta | null | undefined) {
  meta = next ?? null
  emit()
}
export const appMeta = (): AppMeta | null => meta

/**
 * Expose a hook/callback for modules to register a nav group (up to 3 levels deep).
 */
export function registerNavGroup(group: Omit<NavGroupDef, "order"> & { order?: number }): () => void {
  moduleGroups.set(group.id, { ...group, order: group.order ?? 50 })
  emit()
  return () => {
    if (moduleGroups.delete(group.id)) emit()
  }
}

/**
 * Expose a hook/callback for modules to add an item to a nav group.
 */
export function registerNavItem(item: Omit<NavItemDef, "order"> & { order?: number }): () => void {
  moduleItems.set(item.id, { ...item, order: item.order ?? 50 })
  emit()
  return () => {
    if (moduleItems.delete(item.id)) emit()
  }
}

const asOverride = (v: unknown): NavConfigOverride | null =>
  v && typeof v === "object" && Array.isArray((v as NavConfigOverride).groups) ? (v as NavConfigOverride) : null

/** Whether this app's server stores the arrangement (an older one does not declare the setting). */
const serverKeeps = () => allSettings().some((s) => s.full_key === NAV_SETTING_KEY)

/** This browser's storage: a cache of the server's arrangement, and the one-time migration marker. */
function browserStore(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

function readCache(): NavConfigOverride | null {
  try {
    const raw = browserStore()?.getItem(NAV_SETTING_KEY)
    return raw ? asOverride(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function cacheOverride(config: NavConfigOverride | null) {
  try {
    if (config) browserStore()?.setItem(NAV_SETTING_KEY, JSON.stringify(config))
    else browserStore()?.removeItem(NAV_SETTING_KEY)
  } catch {
    // A private window: the server keeps it.
  }
}

/** The person's arrangement: the server's; this browser's cached copy only when the server keeps none. */
export function readNavOverride(): NavConfigOverride | null {
  if (pending) return pending.value
  if (serverKeeps()) return asOverride(getSetting(NAV_SETTING_KEY))
  return readCache()
}

/**
 * Save the person's arrangement (null: back to the app's menu). The menu shows it at once; when the
 * server refuses it, the menu goes back to what the server keeps and the promise rejects with the
 * server's words, for the caller to show.
 */
export async function saveNavOverride(config: NavConfigOverride | null): Promise<void> {
  pending = { value: config }
  emit()
  if (!serverKeeps()) {
    // An older server: this browser is all there is.
    cacheOverride(config)
    pending = null
    emit()
    throw new Error("This app's server does not store the menu arrangement; it is kept in this browser only.")
  }
  try {
    if (config) await setSetting(NAV_SETTING_KEY, config)
    else await call("DELETE", `/api/settings/${encodeURIComponent(NAV_SETTING_KEY)}`)
    cacheOverride(config)
  } catch (err) {
    pending = null
    emit()
    throw err
  }
}

let migrated = false

/**
 * Once per browser: an arrangement saved before the server stored it (localStorage only) is sent to
 * the server, unless the server already keeps one. Resolves to what happened, for a test or a log.
 */
export async function migrateNavOverride(): Promise<"none" | "sent" | "kept-server" | "failed"> {
  if (migrated) return "none"
  migrated = true
  const store = browserStore()
  try {
    if (!store || !serverKeeps() || store.getItem(MIGRATED_KEY)) return "none"
    const local = readCache()
    const server = asOverride(getSetting(NAV_SETTING_KEY))
    if (!local) {
      store.setItem(MIGRATED_KEY, "1")
      return "none"
    }
    if (server) {
      store.setItem(MIGRATED_KEY, "1")
      cacheOverride(server)
      return "kept-server"
    }
    await setSetting(NAV_SETTING_KEY, local)
    store.setItem(MIGRATED_KEY, "1")
    emit()
    return "sent"
  } catch (err) {
    console.warn("surface: the menu arrangement kept in this browser could not be sent to the server", err)
    migrated = false
    return "failed"
  }
}

const devMode = () => getSetting(DEV_MODE_KEY) === true

const PAGE_DEFAULTS = {
  groups: DEFAULT_NAV_GROUPS,
  placement: DEFAULT_VIEW_PLACEMENT,
  pins: MENU_PINS,
  fallbackGroup: "workspace",
  fallbackOrder: 90,
}

const menuInput = (views: MenuView[]): MenuInput => ({
  views,
  meta,
  devMode: devMode(),
  defaults: PAGE_DEFAULTS,
  moduleGroups: [...moduleGroups.values()],
  moduleItems: [...moduleItems.values()],
  override: readNavOverride(),
  fixed: PAGE_MENU_VIEWS,
})

/** The menu with every layer applied, for the app's views (the manifest's). */
export function resolveAppMenu(views: MenuView[]): MenuModel {
  return resolveMenu(menuInput(views))
}

/** The menu without the person's arrangement: what the editor's changes are measured against. */
export function resolveAppBaseMenu(views: MenuView[]): MenuModel {
  return resolveBaseMenu(menuInput(views))
}

/** Save the person's changes, or remove the setting when they change nothing (the app's menu again). */
export function saveNavChanges(config: NavConfigOverride): Promise<void> {
  return saveNavOverride(emptyDeltas(config) ? null : config)
}

let snapshotChecked = false

/**
 * Once per page load: an arrangement an older editor saved as a snapshot of the whole menu is
 * saved again as the person's changes only (fromSnapshot), so the app's later menu changes reach
 * what they did not touch. The menu reads a snapshot the same way meanwhile.
 */
export async function migrateNavSnapshot(views: MenuView[]): Promise<"none" | "converted" | "failed"> {
  if (snapshotChecked) return "none"
  snapshotChecked = true
  const current = readNavOverride()
  if (!current || current.version === NAV_CONFIG_VERSION || !serverKeeps()) return "none"
  try {
    await saveNavChanges(asDeltas(current, resolveAppBaseMenu(views)))
    return "converted"
  } catch (err) {
    console.warn("surface: the menu arrangement could not be saved as changes", err)
    snapshotChecked = false
    return "failed"
  }
}

/** Merge the layers into a flat list of groups and items (hidden items included). */
export function resolveNavModel(views: MenuView[]): { groups: NavGroupDef[]; items: NavItemDef[] } {
  const { groups, items } = resolveAppMenu(views)
  return { groups, items }
}

/** Build the 3-level nav tree from the app's views. Items at the top level are not in it: see useAppMenu. */
export function buildNavTree(views: MenuView[], includeHidden = false): NavTreeNode[] {
  return buildMenuTree(resolveAppMenu(views), includeHidden).tree
}

export function useNavTree(views: MenuView[], includeHidden = false): NavTreeNode[] {
  useSyncExternalStore(subscribe, () => version)
  return buildNavTree(views, includeHidden)
}

export function useNavModel(views: MenuView[]): { groups: NavGroupDef[]; items: NavItemDef[] } {
  useSyncExternalStore(subscribe, () => version)
  return resolveNavModel(views)
}

/** The whole live menu: top-level items, the group tree, the pins, the home entry, and what is not in it. */
export function useAppMenu(
  views: MenuView[],
  includeHidden = false,
): {
  top: NavItemDef[]
  tree: NavTreeNode[]
  pins: MenuModel["pins"]
  home: MenuModel["home"]
  unplaced: NavItemDef[]
  fixed: string[]
  declared: boolean
} {
  useSyncExternalStore(subscribe, () => version)
  const model = resolveAppMenu(views)
  return {
    ...buildMenuTree(model, includeHidden),
    pins: model.pins,
    home: model.home,
    unplaced: model.unplaced,
    fixed: model.fixed,
    declared: model.declared,
  }
}
