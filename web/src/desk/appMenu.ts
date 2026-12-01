/**
 * The desk menu, assembled from layers. Where two layers give the same view an entry, the higher
 * layer's is the only one (one entry per view). Highest first:
 *
 *   1. the person's arrangement from the menu editor (the setting surface.nav_config): only the
 *      changes they made (NavConfigOverride, version 2), applied over the rest, so a later change
 *      to the app's menu still reaches every item they did not touch;
 *   2. the app's declaration (`meta.menu` in src/generated/<app>.ts): its groups, where it places
 *      each view (group, order, hidden, title) and its pins;
 *   3. items modules register on the page (registerNavItem);
 *   4. a view's own group hint (`View.Group`);
 *   5. without a declaration only: the page's defaults (DEFAULT_NAV_GROUPS, DEFAULT_VIEW_PLACEMENT,
 *      MENU_PINS, the fallback group) and groups modules register (registerNavGroup), so an app
 *      without one is unchanged.
 *
 * One entry per view also holds between pins and the rest of a declared menu (dedupePins).
 *
 * A declared menu is the whole menu: a group is one the app declares (or the person made), and a
 * view no layer places in one is not in the menu. It keeps its "Open ..." command in the palette,
 * the editor lists it under "Not in the menu" where the person can place it, and in developer mode
 * the menu shows it in a last group, "Unplaced". A view the menu already offers another way (the
 * home entry, a pin, the page's own Settings and Layouts entries) is not unplaced.
 *
 * Developer-only views (`meta.devOnly`, or `View.DevOnly`) are left out of the menu and its pins
 * unless developer mode is on; they still open by command and link. A pin or an item naming a view
 * the app does not serve is skipped.
 *
 * Pure: no React, no settings, no server. navGroups.ts feeds it the live inputs.
 */
import type { AppMeta } from "../sdk/types"
import type { MenuPin } from "./menuPins"

export type { MenuPin }

export const MAX_NAV_DEPTH = 3

/** The group id of an item that sits at the top level of the menu, in no group. */
export const TOP_LEVEL = ""

/** The id of the developer-mode group of views a declared menu does not place. */
export const UNPLACED_GROUP = "surface.unplaced"

/** The version of the person's arrangement that holds only their changes (deltas). */
export const NAV_CONFIG_VERSION = 2

export interface NavGroupDef {
  id: string
  title: string
  icon?: string
  /** Optional parent group id (max 3 levels deep). */
  parentId?: string
  /** Lower numbers sort earlier. */
  order: number
}

export interface NavItemDef {
  id: string
  title: string
  icon?: string
  /** Group id this item belongs to; TOP_LEVEL ("") for the menu's top level. */
  groupId: string
  /** Lower numbers sort earlier within the group. */
  order: number
  /** View to open when clicked. */
  viewId?: string
  /** Command to run when clicked (if not a view). */
  commandId?: string
  /** Optional callback for dynamic plugin items. */
  onSelect?: () => void
  hidden?: boolean
}

/**
 * The person's change to a group: only the fields they changed. A group the menu does not have is
 * one they made, and carries its title. `parentId` "" is the top level.
 */
export interface NavGroupDelta {
  id: string
  title?: string
  icon?: string
  parentId?: string
  order?: number
}

/** The person's change to an item (by the item's id: a view's is the view id): only what they changed. */
export interface NavItemDelta {
  id: string
  groupId?: string
  order?: number
  hidden?: boolean
  title?: string
}

/**
 * The person's arrangement (surface.nav_config). Version 2 holds only their changes. Without a
 * version it is a snapshot of the whole menu as an older editor saved it, read as the changes it
 * makes to the present menu (fromSnapshot).
 */
export interface NavConfigOverride {
  version?: number
  groups: NavGroupDelta[]
  items: NavItemDelta[]
}

export interface NavTreeNode {
  kind: "group"
  id: string
  title: string
  icon?: string
  parentId?: string
  order: number
  depth: number
  subgroups: NavTreeNode[]
  items: NavItemDef[]
}

/** What the assembly needs to know of a view (the manifest's ViewDef). */
export interface MenuView {
  id: string
  title: string
  icon?: string
  menu?: boolean
  /** The module's suggestion of a group (module.View.Group). */
  group?: string
  /** module.View.DevOnly. */
  dev_only?: boolean
  /** The module that serves it. */
  module?: string
}

/** The page's own menu, used when the app declares none. */
export interface MenuDefaults {
  groups: NavGroupDef[]
  placement: Record<string, { groupId: string; order: number }>
  pins: MenuPin[]
  /** Where a view nothing places goes. */
  fallbackGroup: string
  fallbackOrder: number
}

export interface MenuInput {
  /** Every view the app serves (the manifest's views). */
  views: MenuView[]
  meta: AppMeta | null | undefined
  devMode: boolean
  defaults: MenuDefaults
  moduleGroups?: NavGroupDef[]
  moduleItems?: NavItemDef[]
  override?: NavConfigOverride | null
  /** Views the page's menu offers on its own, below the app's entries (Settings, Layouts). */
  fixed?: string[]
}

export interface MenuModel {
  /** Whether the app declares its menu (then it is the whole menu). */
  declared: boolean
  /** Every group, sorted. */
  groups: NavGroupDef[]
  /** Every item, hidden ones included (with `hidden`), sorted. Dev-only ones are left out when hidden by mode. */
  items: NavItemDef[]
  /** A declared menu's views (and module items) no layer places, sorted by title: not in the menu. */
  unplaced: NavItemDef[]
  pins: MenuPin[]
  /** The app's home view, when it names one the app serves and the mode shows. */
  home: { view: string; title: string; icon: string } | null
  /** The page's own entries to draw (of MenuInput.fixed): those no item of the menu already gives. */
  fixed: string[]
}

const byOrder = (a: { order: number; title: string }, b: { order: number; title: string }) =>
  a.order - b.order || a.title.localeCompare(b.title)
const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title)

/** The views the menu leaves out in the present mode: the app's devOnly list and views flagged DevOnly. */
export function devOnlyViews(views: MenuView[], meta: AppMeta | null | undefined): Set<string> {
  const out = new Set(meta?.devOnly ?? [])
  for (const v of views) if (v.dev_only) out.add(v.id)
  return out
}

/** Whether the menu and the palette offer a view in the present mode. */
export function discoverable(
  viewId: string,
  views: MenuView[],
  meta: AppMeta | null | undefined,
  devMode: boolean,
): boolean {
  return devMode || !devOnlyViews(views, meta).has(viewId)
}

/**
 * The commands the palette leaves out in the present mode (none in developer mode): a dev-only
 * view's Open command, and every command of a module whose views are all dev-only (its own
 * "Terminal: open" as well as "Open Terminal"). A module with no views keeps its commands. Like
 * the menu, this is discovery, not access: the commands still run by key, by name and from the agent.
 */
export function paletteHidden(
  commands: { id: string; module: string }[],
  views: MenuView[],
  meta: AppMeta | null | undefined,
  devMode: boolean,
): Set<string> {
  const out = new Set<string>()
  if (devMode) return out
  const devOnly = devOnlyViews(views, meta)
  if (devOnly.size === 0) return out
  const devModules = new Map<string, boolean>()
  for (const v of views) {
    if (!v.module) continue
    devModules.set(v.module, (devModules.get(v.module) ?? true) && devOnly.has(v.id))
  }
  for (const c of commands) {
    if ((c.id.startsWith("open.") && devOnly.has(c.id.slice(5))) || devModules.get(c.module)) out.add(c.id)
  }
  return out
}

/** Calculate depth of a group (1 = root, 2 = child, 3 = grandchild). */
export function groupDepth(groupId: string | undefined, byId: Map<string, NavGroupDef>): number {
  let d = 0
  let cur = groupId
  const seen = new Set<string>()
  while (cur && !seen.has(cur) && d < 10) {
    seen.add(cur)
    const g = byId.get(cur)
    if (!g) break
    d++
    cur = g.parentId
  }
  return Math.max(1, d)
}

/** A missing parent makes a group top-level; a group deeper than MAX_NAV_DEPTH moves up. */
function clampGroups(groups: Map<string, NavGroupDef>) {
  for (const g of groups.values()) {
    if (g.parentId && !groups.has(g.parentId)) g.parentId = undefined
    if (groupDepth(g.id, groups) > MAX_NAV_DEPTH) {
      const parent = g.parentId ? groups.get(g.parentId) : undefined
      g.parentId = parent?.parentId
    }
  }
}

/** The menu from the app's declaration (or the page's defaults) and the modules, without the person's arrangement. */
function assemble(input: MenuInput): MenuModel {
  const { views, meta, devMode, defaults } = input
  const moduleGroups = input.moduleGroups ?? []
  const moduleItems = input.moduleItems ?? []
  const declared = meta?.menu ?? null
  const served = new Map(views.map((v) => [v.id, v]))
  const hiddenByMode = devMode ? new Set<string>() : devOnlyViews(views, meta)
  const shows = (viewId: string) => served.has(viewId) && !hiddenByMode.has(viewId)

  // Groups: the app's, or the page's defaults with the modules' over them. A declared menu is the whole menu.
  const groups = new Map<string, NavGroupDef>()
  if (declared) {
    for (const g of declared.groups)
      groups.set(g.id, { id: g.id, title: g.title, parentId: g.parent || undefined, order: g.order })
  } else {
    for (const g of defaults.groups) groups.set(g.id, { ...g })
    for (const g of moduleGroups) groups.set(g.id, { ...g })
  }
  clampGroups(groups)
  const known = (groupId: string | undefined): groupId is string =>
    groupId === TOP_LEVEL ? !!declared : !!groupId && groups.has(groupId)

  const appItems = new Map((declared?.items ?? []).map((i) => [i.view, i]))
  const candidates = views.filter((v) => (v.menu === true || appItems.has(v.id)) && shows(v.id))
  const items: NavItemDef[] = []
  const unplaced: NavItemDef[] = []
  const hasView = new Set<string>()
  const viewItem = (v: MenuView, groupId: string, order: number, extra: Partial<NavItemDef> = {}): NavItemDef => ({
    id: v.id,
    title: v.title,
    icon: v.icon,
    groupId,
    order,
    viewId: v.id,
    hidden: false,
    ...extra,
  })

  // The app's placement (or, without a declaration, the page's default placement).
  for (const v of candidates) {
    const placed = appItems.get(v.id)
    if (placed) {
      const groupId = placed.group ?? TOP_LEVEL
      if (!known(groupId)) continue
      items.push(viewItem(v, groupId, placed.order, { title: placed.title || v.title, hidden: placed.hidden ?? false }))
      hasView.add(v.id)
    } else if (!declared && defaults.placement[v.id]) {
      const dflt = defaults.placement[v.id]
      if (!known(dflt.groupId)) continue
      items.push(viewItem(v, dflt.groupId, dflt.order))
      hasView.add(v.id)
    }
  }

  // Modules' items: under the app's placement, over a view's hint. In a declared menu, only into a declared group.
  for (const mi of moduleItems) {
    if (items.some((x) => x.id === mi.id)) continue
    if (mi.viewId && (!shows(mi.viewId) || hasView.has(mi.viewId))) continue
    if (declared && (mi.groupId === TOP_LEVEL || !known(mi.groupId))) {
      if (!mi.viewId) unplaced.push({ ...mi, groupId: UNPLACED_GROUP })
      continue
    }
    items.push({ ...mi, groupId: known(mi.groupId) ? mi.groupId : defaults.fallbackGroup })
    if (mi.viewId) hasView.add(mi.viewId)
  }

  // A view's own hint, when it names a group the menu has; else the page's fallback, or (declared) not in the menu.
  const pins: MenuPin[] = declared
    ? declared.pins
        .filter((p) => shows(p.view))
        .map((p) => {
          const v = served.get(p.view)
          return {
            view: p.view,
            ...(p.args ? { args: p.args } : {}),
            icon: p.icon || v?.icon || "app-window",
            label: p.label || v?.title || p.view,
          }
        })
    : defaults.pins.filter((p) => shows(p.view))
  const home = meta?.home && shows(meta.home) ? { view: meta.home, title: "Home", icon: "house" } : null
  const elsewhere = new Set([...pins.map((p) => p.view), ...(home ? [home.view] : []), ...(input.fixed ?? [])])
  for (const v of candidates) {
    if (hasView.has(v.id)) continue
    if (v.group && v.group !== TOP_LEVEL && known(v.group)) {
      items.push(viewItem(v, v.group, defaults.fallbackOrder))
    } else if (!declared) {
      items.push(viewItem(v, defaults.fallbackGroup, defaults.fallbackOrder))
    } else if (!elsewhere.has(v.id)) {
      unplaced.push(viewItem(v, UNPLACED_GROUP, defaults.fallbackOrder))
    }
    hasView.add(v.id)
  }

  return {
    declared: !!declared,
    groups: [...groups.values()].sort(byOrder),
    items: items.sort(byOrder),
    unplaced: unplaced.sort(byTitle),
    pins,
    home,
    fixed: fixedEntries(input, !!declared, items),
  }
}

/** The page's own entries no item gives (in a declared menu; without one the page is as it was). */
function fixedEntries(input: MenuInput, declared: boolean, items: NavItemDef[]): string[] {
  const served = new Set(input.views.map((v) => v.id))
  const given = new Set(items.map((i) => i.viewId).filter(Boolean))
  return (input.fixed ?? []).filter((v) => served.has(v) && !(declared && given.has(v)))
}

const isDeltas = (o: NavConfigOverride) => o.version === NAV_CONFIG_VERSION

/** The person's own groups an older editor made ("custom.<slug>-<n>"). */
const personsGroup = (id: string) => id.startsWith("custom.")

/**
 * An older editor's snapshot of the whole menu, read as the changes it makes to base (the menu
 * without it). Kept: a group the person made, and a group's order or parent; an item's group
 * (when that group still exists), its order with it, and its visibility. Dropped: a group that is
 * no longer the app's or the page's (the snapshot copied every group it saw), titles and icons
 * (that editor could not rename, so a difference is the app's later change), and a view the menu
 * does not place that the snapshot had at the top level (where the old fallback put it).
 */
export function fromSnapshot(snapshot: NavConfigOverride, base: MenuModel): NavConfigOverride {
  const baseGroups = new Map(base.groups.map((g) => [g.id, g]))
  const groups: NavGroupDelta[] = []
  const targets = new Set(baseGroups.keys())
  for (const g of snapshot.groups ?? []) {
    const b = baseGroups.get(g.id)
    if (b) {
      const d: NavGroupDelta = { id: g.id }
      if (typeof g.order === "number" && g.order !== b.order) d.order = g.order
      if ((g.parentId || undefined) !== b.parentId) d.parentId = g.parentId ?? TOP_LEVEL
      if (Object.keys(d).length > 1) groups.push(d)
    } else if (personsGroup(g.id) && g.title) {
      groups.push({ id: g.id, title: g.title, icon: g.icon, parentId: g.parentId, order: g.order })
      targets.add(g.id)
    }
  }
  const knownTarget = (id: string | undefined) =>
    id !== undefined && (id === TOP_LEVEL ? base.declared : targets.has(id))
  const baseItems = new Map(base.items.map((i) => [i.id, i]))
  const items: NavItemDelta[] = []
  for (const i of snapshot.items ?? []) {
    const b = baseItems.get(i.id)
    const d: NavItemDelta = { id: i.id }
    if (b) {
      const moved = i.groupId !== undefined && i.groupId !== b.groupId
      if (moved && knownTarget(i.groupId)) d.groupId = i.groupId
      if (typeof i.order === "number" && i.order !== b.order && (!moved || d.groupId !== undefined)) d.order = i.order
      if (i.hidden !== undefined && !!i.hidden !== !!b.hidden) d.hidden = !!i.hidden
    } else if (i.groupId && knownTarget(i.groupId) && !i.hidden) {
      d.groupId = i.groupId
      if (typeof i.order === "number") d.order = i.order
    }
    if (Object.keys(d).length > 1) items.push(d)
  }
  return { version: NAV_CONFIG_VERSION, groups, items }
}

/** The person's arrangement as changes, whichever form it was saved in. */
export function asDeltas(override: NavConfigOverride | null | undefined, base: MenuModel): NavConfigOverride {
  if (!override) return { version: NAV_CONFIG_VERSION, groups: [], items: [] }
  return isDeltas(override) ? override : fromSnapshot(override, base)
}

/** Apply the person's changes over base. */
function applyDeltas(base: MenuModel, deltas: NavConfigOverride, input: MenuInput): MenuModel {
  const groups = new Map(base.groups.map((g) => [g.id, { ...g }]))
  for (const d of deltas.groups ?? []) {
    const g = groups.get(d.id)
    if (g) {
      if (d.title) g.title = d.title
      if (d.icon) g.icon = d.icon
      if (d.parentId !== undefined) g.parentId = d.parentId || undefined
      if (typeof d.order === "number") g.order = d.order
    } else if (d.title) {
      groups.set(d.id, {
        id: d.id,
        title: d.title,
        icon: d.icon || "folder",
        parentId: d.parentId || undefined,
        order: d.order ?? 100,
      })
    }
  }
  clampGroups(groups)
  const known = (id: string | undefined): id is string =>
    id !== undefined && (id === TOP_LEVEL ? base.declared : groups.has(id))
  const changes = new Map((deltas.items ?? []).map((d) => [d.id, d]))
  const apply = (item: NavItemDef, d: NavItemDelta): NavItemDef => ({
    ...item,
    groupId: known(d.groupId) ? d.groupId : item.groupId,
    order: typeof d.order === "number" ? d.order : item.order,
    hidden: d.hidden ?? item.hidden,
    title: d.title || item.title,
  })
  const items = base.items.map((i) => {
    const d = changes.get(i.id)
    return d ? apply(i, d) : i
  })
  const unplaced: NavItemDef[] = []
  for (const u of base.unplaced) {
    const d = changes.get(u.id)
    if (d && known(d.groupId)) items.push(apply({ ...u, order: input.defaults.fallbackOrder }, d))
    else unplaced.push(u)
  }
  return {
    ...base,
    groups: [...groups.values()].sort(byOrder),
    items: items.sort(byOrder),
    unplaced,
    fixed: fixedEntries(input, base.declared, items),
  }
}

/**
 * In a declared menu, a pin with no args whose view the menu already shows (a visible item, the
 * home entry or the page's own entry) is a second entry for that view, and goes. A pin with args
 * opens a particular place in the view and stays, and so does one whose item the app or the
 * person hid: then the pin is the view's only entry. The page's default pins, in an app that
 * declares no menu, are left as they were.
 */
function dedupePins(model: MenuModel): MenuModel {
  if (!model.declared) return model
  const shown = new Set<string>(model.fixed)
  if (model.home) shown.add(model.home.view)
  for (const i of model.items) if (i.viewId && !i.hidden) shown.add(i.viewId)
  return { ...model, pins: model.pins.filter((p) => p.args || !shown.has(p.view)) }
}

/** Merge the layers into a flat list of groups and items, and the pins and home. */
export function resolveMenu(input: MenuInput): MenuModel {
  const base = assemble(input)
  if (!input.override) return dedupePins(base)
  return dedupePins(applyDeltas(base, asDeltas(input.override, base), input))
}

/** The same model with no arrangement of the person's: what the editor compares a change with. */
export function resolveBaseMenu(input: MenuInput): MenuModel {
  return assemble(input)
}

const sameParent = (a: string | undefined, b: string | undefined) => (a || undefined) === (b || undefined)

/**
 * The person's arrangement with one item changed: the change merged into what they changed
 * before, then every field that equals the menu without them dropped, so only their own changes
 * are kept. An item with nothing left is removed.
 */
export function withItemChange(
  override: NavConfigOverride | null | undefined,
  base: MenuModel,
  id: string,
  change: Omit<NavItemDelta, "id">,
): NavConfigOverride {
  const cur = asDeltas(override, base)
  const prev = cur.items.find((i) => i.id === id)
  const d: NavItemDelta = { ...prev, ...change, id }
  const b = base.items.find((i) => i.id === id)
  if (b) {
    if (d.groupId === b.groupId) delete d.groupId
    if (d.order === b.order) delete d.order
    if (d.hidden !== undefined && !!d.hidden === !!b.hidden) delete d.hidden
    if (d.title === b.title) delete d.title
  }
  for (const k of Object.keys(d) as (keyof NavItemDelta)[]) if (d[k] === undefined) delete d[k]
  const items = cur.items.filter((i) => i.id !== id)
  if (Object.keys(d).length > 1) items.push(d)
  return { version: NAV_CONFIG_VERSION, groups: cur.groups, items }
}

/** The person's arrangement with one group changed (or, for an id the menu lacks, made), as withItemChange. */
export function withGroupChange(
  override: NavConfigOverride | null | undefined,
  base: MenuModel,
  id: string,
  change: Omit<NavGroupDelta, "id">,
): NavConfigOverride {
  const cur = asDeltas(override, base)
  const prev = cur.groups.find((g) => g.id === id)
  const d: NavGroupDelta = { ...prev, ...change, id }
  const b = base.groups.find((g) => g.id === id)
  if (b) {
    if (d.title === b.title) delete d.title
    if (d.icon === b.icon) delete d.icon
    if (d.order === b.order) delete d.order
    if (d.parentId !== undefined && sameParent(d.parentId, b.parentId)) delete d.parentId
  }
  for (const k of Object.keys(d) as (keyof NavGroupDelta)[]) if (d[k] === undefined) delete d[k]
  const groups = cur.groups.filter((g) => g.id !== id)
  if (Object.keys(d).length > 1) groups.push(d)
  return { version: NAV_CONFIG_VERSION, groups, items: cur.items }
}

/** Whether the arrangement changes nothing (then it is better removed than saved). */
export const emptyDeltas = (o: NavConfigOverride) => o.groups.length === 0 && o.items.length === 0

/**
 * How the editor names each group: its title, or, when another group has the same title, its
 * parent's title before it ("Tools › Advanced"). Never an id.
 */
export function groupLabels(groups: NavGroupDef[]): Map<string, string> {
  const byId = new Map(groups.map((g) => [g.id, g]))
  const count = new Map<string, number>()
  for (const g of groups) count.set(g.title, (count.get(g.title) ?? 0) + 1)
  const out = new Map<string, string>()
  for (const g of groups) {
    const parent = g.parentId ? byId.get(g.parentId) : undefined
    out.set(g.id, (count.get(g.title) ?? 0) > 1 && parent ? `${parent.title} › ${g.title}` : g.title)
  }
  return out
}

/** The developer-mode group of a declared menu's unplaced views, last in the menu. */
export function unplacedGroup(unplaced: NavItemDef[]): NavTreeNode | null {
  if (unplaced.length === 0) return null
  return {
    kind: "group",
    id: UNPLACED_GROUP,
    title: "Unplaced",
    icon: "circle-dashed",
    order: Number.MAX_SAFE_INTEGER,
    depth: 1,
    subgroups: [],
    items: unplaced.map((u) => ({ ...u, groupId: UNPLACED_GROUP })),
  }
}

/** The menu's top level (items in no group) and its group tree. Empty groups are pruned unless includeHidden. */
export function buildMenuTree(
  model: Pick<MenuModel, "groups" | "items">,
  includeHidden = false,
): { top: NavItemDef[]; tree: NavTreeNode[] } {
  const { groups, items } = model
  const nodes = new Map<string, NavTreeNode>()
  const byId = new Map(groups.map((g) => [g.id, g]))
  for (const g of groups) {
    nodes.set(g.id, {
      kind: "group",
      id: g.id,
      title: g.title,
      icon: g.icon,
      parentId: g.parentId,
      order: g.order,
      depth: groupDepth(g.id, byId),
      subgroups: [],
      items: [],
    })
  }

  const top: NavItemDef[] = []
  for (const item of items) {
    if (!includeHidden && item.hidden) continue
    if (item.groupId === TOP_LEVEL) {
      top.push(item)
      continue
    }
    const target = nodes.get(item.groupId) ?? nodes.values().next().value
    if (target) target.items.push(item)
    else top.push(item)
  }

  const roots: NavTreeNode[] = []
  for (const node of nodes.values()) {
    if (node.parentId && nodes.has(node.parentId) && node.depth <= MAX_NAV_DEPTH) {
      nodes.get(node.parentId)?.subgroups.push(node)
    } else {
      roots.push(node)
    }
  }
  const sortNode = (n: NavTreeNode) => {
    n.subgroups.sort(byOrder)
    n.items.sort(byOrder)
    for (const sub of n.subgroups) sortNode(sub)
  }
  roots.sort(byOrder)
  for (const r of roots) sortNode(r)
  top.sort(byOrder)
  if (includeHidden) return { top, tree: roots }

  // Prune empty branches in the live menu.
  const hasContent = (n: NavTreeNode): boolean => {
    n.subgroups = n.subgroups.filter(hasContent)
    return n.items.length > 0 || n.subgroups.length > 0
  }
  return { top, tree: roots.filter(hasContent) }
}

/** The menu's top level in order: groups and top-level items interleaved by their order. */
export function rootEntries(
  top: NavItemDef[],
  tree: NavTreeNode[],
): ({ kind: "item"; item: NavItemDef } | { kind: "group"; group: NavTreeNode })[] {
  const entries = [
    ...top.map((item) => ({ kind: "item" as const, item, order: item.order, title: item.title })),
    ...tree.map((group) => ({ kind: "group" as const, group, order: group.order, title: group.title })),
  ]
  entries.sort(byOrder)
  return entries.map((e) => (e.kind === "item" ? { kind: "item", item: e.item } : { kind: "group", group: e.group }))
}
