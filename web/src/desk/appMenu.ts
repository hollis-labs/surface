/**
 * The desk menu, assembled from layers (lowest first):
 *
 *   1. the app's declaration (`meta.menu` in src/generated/<app>.ts): its groups, where it places each
 *      view (group, order, hidden, title) and its pins; or, when it declares none, the page's defaults
 *      (DEFAULT_NAV_GROUPS, DEFAULT_VIEW_PLACEMENT, MENU_PINS), so an app without one is unchanged;
 *   2. a view's own group hint (`View.Group`), for a view the app's layer does not place;
 *   3. groups and items modules register on the page (registerNavGroup, registerNavItem);
 *   4. the person's arrangement from the menu manager (the setting surface.nav_config), on top.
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

export interface NavConfigOverride {
  groups: NavGroupDef[]
  items: { id: string; groupId: string; order: number; hidden?: boolean; title?: string }[]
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
}

export interface MenuModel {
  /** Every group, sorted. */
  groups: NavGroupDef[]
  /** Every item, hidden ones included (with `hidden`), sorted. Dev-only ones are left out when hidden by mode. */
  items: NavItemDef[]
  pins: MenuPin[]
  /** The app's home view, when it names one the app serves and the mode shows. */
  home: { view: string; title: string; icon: string } | null
}

const byOrder = (a: { order: number; title: string }, b: { order: number; title: string }) =>
  a.order - b.order || a.title.localeCompare(b.title)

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

/** Merge the layers into a flat list of groups and items, and the pins and home. */
export function resolveMenu(input: MenuInput): MenuModel {
  const { views, meta, devMode, defaults } = input
  const moduleGroups = input.moduleGroups ?? []
  const moduleItems = input.moduleItems ?? []
  const override = input.override
  const declared = meta?.menu ?? null
  const served = new Map(views.map((v) => [v.id, v]))
  const hiddenByMode = devMode ? new Set<string>() : devOnlyViews(views, meta)
  const shows = (viewId: string) => served.has(viewId) && !hiddenByMode.has(viewId)

  // Layer 1: the app's groups, or the page's defaults; then the modules' own.
  const appGroups: NavGroupDef[] = declared
    ? declared.groups.map((g) => ({ id: g.id, title: g.title, parentId: g.parent || undefined, order: g.order }))
    : defaults.groups
  const baseGroups = new Map<string, NavGroupDef>()
  for (const g of appGroups) baseGroups.set(g.id, { ...g })
  for (const g of moduleGroups) if (!declared || !baseGroups.has(g.id)) baseGroups.set(g.id, { ...g })
  // Layer 4: the person's groups replace the app's, and the app's and modules' groups they lack are kept.
  if (override?.groups?.length) {
    const kept = new Map(baseGroups)
    baseGroups.clear()
    for (const g of override.groups) baseGroups.set(g.id, { ...g })
    for (const [id, g] of kept) if (!baseGroups.has(id)) baseGroups.set(id, g)
  }

  // Clamp any group whose parent chain exceeds MAX_NAV_DEPTH (3 levels).
  for (const g of baseGroups.values()) {
    if (g.parentId && !baseGroups.has(g.parentId)) g.parentId = undefined
    if (groupDepth(g.id, baseGroups) > MAX_NAV_DEPTH) {
      const parent = g.parentId ? baseGroups.get(g.parentId) : undefined
      g.parentId = parent?.parentId
    }
  }

  // Where an item goes when nothing that names a group can be followed.
  const fallback = declared ? TOP_LEVEL : defaults.fallbackGroup
  const known = (groupId: string | undefined): groupId is string =>
    groupId === TOP_LEVEL ? !!declared : !!groupId && baseGroups.has(groupId)

  // Layer 1-3 for views: the app's placement, else the module's hint, else the fallback.
  const appItems = new Map((declared?.items ?? []).map((i) => [i.view, i]))
  const menuViews = views.filter((v) => v.menu === true || appItems.has(v.id))
  const itemOverrides = new Map((override?.items ?? []).map((i) => [i.id, i]))
  const items: NavItemDef[] = []
  for (const v of menuViews) {
    if (!shows(v.id)) continue
    let groupId: string
    let order: number
    let title = v.title
    let hidden = false
    const placed = appItems.get(v.id)
    const dflt = declared ? undefined : defaults.placement[v.id]
    if (placed) {
      groupId = placed.group ?? TOP_LEVEL
      order = placed.order
      title = placed.title || v.title
      hidden = placed.hidden ?? false
    } else if (dflt) {
      groupId = dflt.groupId
      order = dflt.order
    } else {
      groupId = v.group ?? fallback
      order = defaults.fallbackOrder
    }
    if (!known(groupId)) groupId = v.group && known(v.group) ? v.group : fallback
    const ov = itemOverrides.get(v.id)
    if (ov && (ov.groupId === TOP_LEVEL ? declared : baseGroups.has(ov.groupId))) groupId = ov.groupId
    items.push({
      id: v.id,
      title: ov?.title || title,
      icon: v.icon,
      groupId: known(groupId) ? groupId : fallback,
      order: ov?.order ?? order,
      viewId: v.id,
      hidden: ov?.hidden ?? hidden,
    })
  }

  for (const mi of moduleItems) {
    if (items.some((x) => x.id === mi.id)) continue
    if (mi.viewId && !shows(mi.viewId)) continue
    const ov = itemOverrides.get(mi.id)
    const target = ov && (ov.groupId === TOP_LEVEL ? declared : baseGroups.has(ov.groupId)) ? ov.groupId : mi.groupId
    items.push({
      ...mi,
      groupId: known(target) ? target : fallback,
      order: ov?.order ?? mi.order,
      hidden: ov?.hidden ?? mi.hidden,
    })
  }

  // Pins: the app's replace the page's.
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

  return {
    groups: [...baseGroups.values()].sort(byOrder),
    items: items.sort(byOrder),
    pins,
    home,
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
