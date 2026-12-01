import assert from "node:assert/strict"
import test from "node:test"
import type { AppMeta } from "../sdk/types.ts"
import {
  buildMenuTree,
  devOnlyViews,
  discoverable,
  type MenuDefaults,
  type MenuView,
  resolveMenu,
  rootEntries,
  TOP_LEVEL,
} from "./appMenu.ts"

// The page's defaults, in the shape navGroups.ts passes them (a small stand-in for
// DEFAULT_NAV_GROUPS, DEFAULT_VIEW_PLACEMENT and MENU_PINS).
const defaults: MenuDefaults = {
  groups: [
    { id: "workspace", title: "Workspace", icon: "target", order: 10 },
    { id: "knowledge", title: "Knowledge", icon: "notebook-pen", order: 20 },
    { id: "previews", title: "Previews", icon: "swatch-book", order: 35 },
  ],
  placement: {
    notes: { groupId: "knowledge", order: 10 },
    files: { groupId: "knowledge", order: 20 },
    "surface.gallery": { groupId: "previews", order: 10 },
  },
  pins: [
    { view: "surface.gallery", args: { section: "cards" }, icon: "swatch-book", label: "Components" },
    { view: "align", icon: "git-compare-arrows", label: "Align" },
  ],
  fallbackGroup: "workspace",
  fallbackOrder: 90,
}

const views: MenuView[] = [
  { id: "notes", title: "Notes", icon: "notebook", menu: true },
  { id: "files", title: "Files", icon: "folder", menu: true },
  { id: "terminal", title: "Terminal", icon: "terminal", menu: true },
  { id: "tools", title: "Tools", icon: "wrench", menu: true, group: "knowledge" },
  { id: "surface.gallery", title: "Components", icon: "swatch-book", menu: true, dev_only: true },
  { id: "surface.cards", title: "Cards", icon: "cards", menu: false },
  { id: "debug", title: "Debug", icon: "bug", menu: true },
]

const noMeta: AppMeta = { home: null, menu: null, devOnly: [] }

const place = (m: ReturnType<typeof resolveMenu>) =>
  Object.fromEntries(m.items.map((i) => [i.id, `${i.groupId}@${i.order}${i.hidden ? " hidden" : ""}`]))

test("without a declaration the page's defaults apply, as before", () => {
  const m = resolveMenu({ views, meta: noMeta, devMode: true, defaults })
  assert.deepEqual(
    m.groups.map((g) => g.id),
    ["workspace", "knowledge", "previews"],
  )
  assert.deepEqual(place(m), {
    notes: "knowledge@10",
    files: "knowledge@20",
    "surface.gallery": "previews@10",
    // A view the defaults do not place, with a hint: the hint's group.
    tools: "knowledge@90",
    // Neither: the fallback group, as before.
    terminal: "workspace@90",
    debug: "workspace@90",
  })
  // The page's pins, only for views the app serves (no align here).
  assert.deepEqual(
    m.pins.map((p) => p.view),
    ["surface.gallery"],
  )
  assert.equal(m.home, null)
  // A null meta (an app built before meta existed) is the same.
  assert.deepEqual(resolveMenu({ views, meta: null, devMode: true, defaults }), m)
})

const declared: AppMeta = {
  home: "notes",
  menu: {
    groups: [
      { id: "work", title: "Work", order: 20 },
      { id: "work.docs", title: "Docs", parent: "work", order: 1 },
      { id: "tools-group", title: "Tooling", order: 30 },
    ],
    items: [
      { view: "notes", group: "work.docs", order: 1, title: "All notes" },
      { view: "files", group: "work", order: 2, hidden: true },
      { view: "terminal", order: 5 },
      // A view the module does not list in the menu: the app places it, so it is in.
      { view: "surface.cards", group: "tools-group", order: 1 },
      // A view the app does not serve: skipped.
      { view: "ghost", group: "work", order: 3 },
      // A group the declaration lacks: the top level.
      { view: "debug", group: "nowhere", order: 9 },
    ],
    pins: [
      { view: "files", label: "Today's files", args: { tag: "today" } },
      { view: "ghost", label: "Not served" },
      { view: "terminal", icon: "square-terminal" },
    ],
  },
  devOnly: ["debug"],
}

test("an app's declaration replaces the defaults: groups, placement, titles, hidden items and pins", () => {
  const m = resolveMenu({ views, meta: declared, devMode: true, defaults })
  assert.deepEqual(
    m.groups.map((g) => `${g.id}<${g.parentId ?? ""}`),
    ["work.docs<work", "work<", "tools-group<"],
  )
  assert.deepEqual(place(m), {
    notes: "work.docs@1",
    files: "work@2 hidden",
    terminal: `${TOP_LEVEL}@5`,
    "surface.cards": "tools-group@1",
    debug: `${TOP_LEVEL}@9`,
    // Not placed by the app: its module's hint names a group the app does not declare, so the top level.
    tools: `${TOP_LEVEL}@90`,
    // Not placed, no hint: the top level, not the page's "previews" group.
    "surface.gallery": `${TOP_LEVEL}@90`,
  })
  assert.equal(m.items.find((i) => i.id === "notes")?.title, "All notes")
  // Pins: the app's, in its order, skipping a view it does not serve; label and icon default to the view's.
  assert.deepEqual(m.pins, [
    { view: "files", args: { tag: "today" }, icon: "folder", label: "Today's files" },
    { view: "terminal", icon: "square-terminal", label: "Terminal" },
  ])
  assert.deepEqual(m.home, { view: "notes", title: "Home", icon: "house" })
})

test("a module's group hint places a view the app does not, when the group exists", () => {
  const meta: AppMeta = {
    home: null,
    menu: { groups: [{ id: "knowledge", title: "Knowledge", order: 1 }], items: [], pins: [] },
    devOnly: [],
  }
  const m = resolveMenu({ views, meta, devMode: true, defaults })
  assert.equal(place(m).tools, "knowledge@90")
  // An empty declared pin list means no pins, not the page's.
  assert.deepEqual(m.pins, [])
})

test("hidden items stay in the model and leave the live menu", () => {
  const m = resolveMenu({ views, meta: declared, devMode: true, defaults })
  const live = buildMenuTree(m)
  const work = live.tree.find((g) => g.id === "work")
  assert.ok(work)
  assert.deepEqual(
    work.items.map((i) => i.id),
    [],
  )
  assert.deepEqual(
    work.subgroups.map((g) => g.id),
    ["work.docs"],
  )
  const all = buildMenuTree(m, true)
  assert.deepEqual(
    all.tree.find((g) => g.id === "work")?.items.map((i) => i.id),
    ["files"],
  )
  // Top-level items and groups interleave by order.
  assert.deepEqual(
    rootEntries(live.top, live.tree).map((e) => (e.kind === "item" ? e.item.id : `[${e.group.id}]`)),
    ["terminal", "debug", "[work]", "[tools-group]", "surface.gallery", "tools"],
  )
})

test("developer-only views leave the menu, the pins and the home entry unless developer mode is on", () => {
  assert.deepEqual([...devOnlyViews(views, declared)].sort(), ["debug", "surface.gallery"])
  assert.equal(discoverable("surface.gallery", views, noMeta, false), false)
  assert.equal(discoverable("surface.gallery", views, noMeta, true), true)
  assert.equal(discoverable("notes", views, noMeta, false), true)

  // Defaults: the gallery (View.DevOnly) is out of its group and the pins.
  const off = resolveMenu({ views, meta: noMeta, devMode: false, defaults })
  assert.equal(
    off.items.some((i) => i.id === "surface.gallery"),
    false,
  )
  assert.deepEqual(off.pins, [])
  const on = resolveMenu({ views, meta: noMeta, devMode: true, defaults })
  assert.equal(
    on.items.some((i) => i.id === "surface.gallery"),
    true,
  )

  // Declared: meta.devOnly hides an item the app placed, and a dev-only home has no entry.
  const meta: AppMeta = {
    ...declared,
    home: "debug",
    menu: { groups: declared.menu?.groups ?? [], items: declared.menu?.items ?? [], pins: [{ view: "debug" }] },
  }
  const declaredOff = resolveMenu({ views, meta, devMode: false, defaults })
  assert.equal(
    declaredOff.items.some((i) => i.id === "debug"),
    false,
  )
  assert.deepEqual(declaredOff.pins, [])
  assert.equal(declaredOff.home, null)
  const declaredOn = resolveMenu({ views, meta, devMode: true, defaults })
  assert.equal(declaredOn.pins[0]?.view, "debug")
  assert.equal(declaredOn.home?.view, "debug")

  // A module's registered item for a dev-only view is left out too.
  const reg = resolveMenu({
    views,
    meta: noMeta,
    devMode: false,
    defaults,
    moduleItems: [{ id: "x.gallery", title: "Gallery", groupId: "workspace", order: 1, viewId: "surface.gallery" }],
  })
  assert.equal(
    reg.items.some((i) => i.id === "x.gallery"),
    false,
  )
})

test("home is the app's view when it serves it, and nothing otherwise", () => {
  assert.equal(resolveMenu({ views, meta: { ...noMeta, home: "ghost" }, devMode: true, defaults }).home, null)
  assert.deepEqual(resolveMenu({ views, meta: { ...noMeta, home: "files" }, devMode: true, defaults }).home, {
    view: "files",
    title: "Home",
    icon: "house",
  })
})

test("modules' registered groups and items sit under the app's declaration", () => {
  const m = resolveMenu({
    views,
    meta: declared,
    devMode: true,
    defaults,
    // Same id as a declared group: the app's wins.
    moduleGroups: [
      { id: "work", title: "Module's Work", order: 99 },
      { id: "plugin", title: "Plugin", order: 40 },
    ],
    moduleItems: [
      { id: "plugin.run", title: "Run", groupId: "plugin", order: 1, commandId: "plugin.run" },
      { id: "plugin.lost", title: "Lost", groupId: "missing", order: 2, commandId: "plugin.lost" },
    ],
  })
  assert.equal(m.groups.find((g) => g.id === "work")?.title, "Work")
  assert.equal(place(m)["plugin.run"], "plugin@1")
  assert.equal(place(m)["plugin.lost"], `${TOP_LEVEL}@2`)
})

test("the person's arrangement wins over the app's and the defaults", () => {
  const override = {
    groups: [{ id: "mine", title: "Mine", order: 1 }],
    items: [
      { id: "notes", groupId: "mine", order: 3, title: "My notes" },
      { id: "files", groupId: "work", order: 2, hidden: false },
      { id: "terminal", groupId: "gone", order: 7 },
    ],
  }
  const m = resolveMenu({ views, meta: declared, devMode: true, defaults, override })
  // The person's groups first; the app's groups they lack are kept.
  assert.deepEqual(m.groups.map((g) => g.id).sort(), ["mine", "tools-group", "work", "work.docs"])
  const p = place(m)
  assert.equal(p.notes, "mine@3")
  assert.equal(m.items.find((i) => i.id === "notes")?.title, "My notes")
  // Un-hidden by the person.
  assert.equal(p.files, "work@2")
  // A group that no longer exists: the app's placement stays, the person's order applies.
  assert.equal(p.terminal, `${TOP_LEVEL}@7`)

  // A person may move an item to the top level of a declared menu.
  const toTop = resolveMenu({
    views,
    meta: declared,
    devMode: true,
    defaults,
    override: { groups: [], items: [{ id: "notes", groupId: TOP_LEVEL, order: 0 }] },
  })
  assert.equal(place(toTop).notes, `${TOP_LEVEL}@0`)

  // Over the defaults, as before: groups replaced, defaults kept, "" is no group there.
  const overDefaults = resolveMenu({
    views,
    meta: noMeta,
    devMode: true,
    defaults,
    override: { groups: [{ id: "mine", title: "Mine", order: 1 }], items: [{ id: "notes", groupId: "", order: 4 }] },
  })
  assert.deepEqual(
    overDefaults.groups.map((g) => g.id),
    ["mine", "workspace", "knowledge", "previews"],
  )
  assert.equal(place(overDefaults).notes, "knowledge@4")
})

test("groups deeper than three levels are clamped, and a missing parent makes a group top-level", () => {
  const meta: AppMeta = {
    home: null,
    menu: {
      groups: [
        { id: "a", title: "A", order: 1 },
        { id: "b", title: "B", parent: "a", order: 1 },
        { id: "c", title: "C", parent: "b", order: 1 },
        { id: "d", title: "D", parent: "c", order: 1 },
        { id: "e", title: "E", parent: "missing", order: 2 },
      ],
      items: [{ view: "notes", group: "d", order: 1 }],
      pins: [],
    },
    devOnly: [],
  }
  const m = resolveMenu({ views, meta, devMode: true, defaults })
  const byId = Object.fromEntries(m.groups.map((g) => [g.id, g.parentId]))
  assert.equal(byId.d, "b")
  assert.equal(byId.e, undefined)
})
