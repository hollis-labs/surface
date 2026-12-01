import assert from "node:assert/strict"
import test from "node:test"
import type { AppMeta } from "../sdk/types.ts"
import {
  asDeltas,
  buildMenuTree,
  devOnlyViews,
  discoverable,
  fromSnapshot,
  groupLabels,
  type MenuDefaults,
  type MenuView,
  NAV_CONFIG_VERSION,
  paletteHidden,
  resolveBaseMenu,
  resolveMenu,
  rootEntries,
  TOP_LEVEL,
  UNPLACED_GROUP,
  unplacedGroup,
  withGroupChange,
  withItemChange,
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
      // A group the declaration lacks (generate refuses it; a hand-written meta may not): not placed.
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
  assert.equal(m.declared, true)
  assert.deepEqual(
    m.groups.map((g) => `${g.id}<${g.parentId ?? ""}`),
    ["work.docs<work", "work<", "tools-group<"],
  )
  assert.deepEqual(place(m), {
    notes: "work.docs@1",
    files: "work@2 hidden",
    terminal: `${TOP_LEVEL}@5`,
    "surface.cards": "tools-group@1",
  })
  // A declared menu is the whole menu: what the app does not place (debug's group is not declared;
  // tools' hint names a group the app does not declare; the gallery has no hint) is not in it.
  assert.deepEqual(
    m.unplaced.map((i) => `${i.id}@${i.groupId}`),
    [`surface.gallery@${UNPLACED_GROUP}`, `debug@${UNPLACED_GROUP}`, `tools@${UNPLACED_GROUP}`],
  )
  assert.equal(m.items.find((i) => i.id === "notes")?.title, "All notes")
  // Pins: the app's, in its order, skipping a view it does not serve; the icon defaults to the view's.
  // The terminal pin has no args and the menu shows terminal at the top level: one entry, the item.
  assert.deepEqual(m.pins, [{ view: "files", args: { tag: "today" }, icon: "folder", label: "Today's files" }])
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
  // Top-level items and groups interleave by order; nothing the app did not place is among them.
  assert.deepEqual(
    rootEntries(live.top, live.tree).map((e) => (e.kind === "item" ? e.item.id : `[${e.group.id}]`)),
    ["terminal", "[work]", "[tools-group]"],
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
    menu: {
      groups: declared.menu?.groups ?? [],
      items: declared.menu?.items ?? [],
      pins: [{ view: "debug", args: { level: "all" } }],
    },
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
  const moduleGroups = [
    { id: "work", title: "Module's Work", order: 99 },
    { id: "plugin", title: "Plugin", order: 40 },
  ]
  const moduleItems = [
    { id: "plugin.run", title: "Run", groupId: "plugin", order: 1, commandId: "plugin.run" },
    { id: "plugin.lost", title: "Lost", groupId: "missing", order: 2, commandId: "plugin.lost" },
    { id: "plugin.work", title: "Work it", groupId: "work", order: 3, commandId: "plugin.work" },
  ]
  const m = resolveMenu({ views, meta: declared, devMode: true, defaults, moduleGroups, moduleItems })
  // A declared menu is the whole menu: the app's group wins, and a module's own group is not added.
  assert.equal(m.groups.find((g) => g.id === "work")?.title, "Work")
  assert.equal(
    m.groups.some((g) => g.id === "plugin"),
    false,
  )
  // A module's item goes in only when it names a declared group; the others are not in the menu.
  assert.equal(place(m)["plugin.work"], "work@3")
  assert.deepEqual(
    m.unplaced.filter((i) => i.id.startsWith("plugin.")).map((i) => i.id),
    ["plugin.lost", "plugin.run"],
  )
  // Without a declaration, as before: the module's group is added, and a missing group is the fallback.
  const d = resolveMenu({ views, meta: noMeta, devMode: true, defaults, moduleGroups, moduleItems })
  assert.equal(place(d)["plugin.run"], "plugin@1")
  assert.equal(place(d)["plugin.lost"], "workspace@2")
})

test("one entry per view: the higher layer's", () => {
  const meta: AppMeta = {
    home: null,
    menu: {
      groups: [
        { id: "work", title: "Work", order: 1 },
        { id: "knowledge", title: "Knowledge", order: 2 },
      ],
      items: [{ view: "notes", group: "work", order: 1 }],
      pins: [],
    },
    devOnly: [],
  }
  const m = resolveMenu({
    views,
    meta,
    devMode: true,
    defaults,
    fixed: ["surface.settings"],
    moduleItems: [
      // The app places notes: the module's item for the same view goes.
      { id: "x.notes", title: "Notes (module)", groupId: "knowledge", order: 1, viewId: "notes" },
      // The app does not place tools: the module's item wins over the view's own hint (knowledge).
      { id: "x.tools", title: "Tools (module)", groupId: "work", order: 2, viewId: "tools" },
    ],
  })
  const perView = new Map<string, number>()
  for (const i of [...m.items, ...m.unplaced]) perView.set(i.viewId ?? i.id, (perView.get(i.viewId ?? i.id) ?? 0) + 1)
  assert.deepEqual(
    [...perView.values()].filter((n) => n > 1),
    [],
  )
  assert.equal(place(m).notes, "work@1")
  assert.equal(place(m)["x.tools"], "work@2")
  assert.equal(place(m).tools, undefined)
})

test("the page's own entries (Settings, Layouts) give way to an item for the same view, in a declared menu", () => {
  const all: MenuView[] = [
    ...views,
    { id: "surface.settings", title: "Settings", icon: "settings", menu: true },
    { id: "surface.layouts", title: "Layouts", icon: "layout-dashboard", menu: true },
  ]
  const fixed = ["surface.settings", "surface.layouts"]
  const meta: AppMeta = {
    home: null,
    menu: {
      groups: [{ id: "sys", title: "System", order: 1 }],
      items: [{ view: "surface.settings", group: "sys", order: 1 }],
      pins: [],
    },
    devOnly: [],
  }
  const m = resolveMenu({ views: all, meta, devMode: true, defaults, fixed })
  assert.deepEqual(m.fixed, ["surface.layouts"])
  // Layouts is in the menu as the page's own entry, so it is not unplaced.
  assert.equal(
    m.unplaced.some((i) => i.id === "surface.layouts"),
    false,
  )
  // Without a declaration the page's entries stay as they were, beside the default placement.
  assert.deepEqual(resolveMenu({ views: all, meta: noMeta, devMode: true, defaults, fixed }).fixed, fixed)
})

test("a view the menu offers another way (home, a pin) is not unplaced; the Unplaced group is last", () => {
  const m = resolveMenu({ views, meta: { ...declared, home: "debug" }, devMode: true, defaults })
  // debug is home and terminal is pinned and placed; files is pinned.
  assert.deepEqual(
    m.unplaced.map((i) => i.id),
    ["surface.gallery", "tools"],
  )
  const g = unplacedGroup(m.unplaced)
  assert.equal(g?.title, "Unplaced")
  const live = buildMenuTree(m)
  const roots = [...rootEntries(live.top, live.tree), ...(g ? [{ kind: "group" as const, group: g }] : [])]
  const last = roots.at(-1)
  assert.equal(last?.kind === "group" ? last.group.id : "", UNPLACED_GROUP)
  assert.equal(unplacedGroup([]), null)
  // Without a declaration nothing is unplaced: the page's fallback places every view.
  assert.deepEqual(resolveMenu({ views, meta: noMeta, devMode: true, defaults }).unplaced, [])
  // Developer mode off: a dev-only view is not offered at all, unplaced or not.
  assert.deepEqual(
    resolveMenu({ views, meta: declared, devMode: false, defaults }).unplaced.map((i) => i.id),
    ["tools"],
  )
})

test("the person's arrangement wins over the app's and the defaults", () => {
  const override = {
    version: NAV_CONFIG_VERSION,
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
    override: { version: NAV_CONFIG_VERSION, groups: [], items: [{ id: "notes", groupId: TOP_LEVEL, order: 0 }] },
  })
  assert.equal(place(toTop).notes, `${TOP_LEVEL}@0`)

  // Over the defaults, as before: the person's group added, defaults kept, "" is no group there.
  const overDefaults = resolveMenu({
    views,
    meta: noMeta,
    devMode: true,
    defaults,
    override: {
      version: NAV_CONFIG_VERSION,
      groups: [{ id: "mine", title: "Mine", order: 1 }],
      items: [{ id: "notes", groupId: "", order: 4 }],
    },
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

test("the person places an unplaced view from the editor's Not in the menu", () => {
  const base = resolveBaseMenu({ views, meta: declared, devMode: true, defaults })
  const ov = withItemChange(null, base, "tools", { groupId: "work" })
  assert.deepEqual(ov, { version: NAV_CONFIG_VERSION, groups: [], items: [{ id: "tools", groupId: "work" }] })
  const m = resolveMenu({ views, meta: declared, devMode: true, defaults, override: ov })
  assert.equal(place(m).tools, "work@90")
  assert.equal(
    m.unplaced.some((i) => i.id === "tools"),
    false,
  )
})

test("the editor saves only the person's changes, and a later app change reaches what they did not touch", () => {
  const input = { views, meta: declared, devMode: true, defaults }
  const base = resolveBaseMenu(input)
  // Show files (the app hides it), move terminal down, add a group of their own.
  let ov = withItemChange(null, base, "files", { hidden: false })
  ov = withItemChange(ov, base, "terminal", { order: 20 })
  ov = withGroupChange(ov, base, "custom.mine-1", { title: "Mine", icon: "star", parentId: TOP_LEVEL, order: 100 })
  assert.deepEqual(ov, {
    version: NAV_CONFIG_VERSION,
    groups: [{ id: "custom.mine-1", title: "Mine", icon: "star", parentId: "", order: 100 }],
    items: [
      { id: "files", hidden: false },
      { id: "terminal", order: 20 },
    ],
  })
  // Setting a field back to the app's value drops it; an item with nothing left is removed.
  assert.deepEqual(withItemChange(ov, base, "terminal", { order: 5 }).items, [{ id: "files", hidden: false }])
  assert.deepEqual(withGroupChange(ov, base, "work", { order: 20 }).groups, ov.groups)

  // The app's next release renames notes, moves cards and reorders the Work group.
  const next: AppMeta = {
    ...declared,
    menu: {
      groups: (declared.menu?.groups ?? []).map((g) => (g.id === "work" ? { ...g, order: 5 } : g)),
      items: (declared.menu?.items ?? []).map((i) =>
        i.view === "notes" ? { ...i, title: "Notebook" } : i.view === "surface.cards" ? { ...i, group: "work" } : i,
      ),
      pins: declared.menu?.pins ?? [],
    },
  }
  const m = resolveMenu({ ...input, meta: next, override: ov })
  assert.equal(m.items.find((i) => i.id === "notes")?.title, "Notebook")
  assert.equal(place(m)["surface.cards"], "work@1")
  assert.equal(m.groups.find((g) => g.id === "work")?.order, 5)
  // ...and the person's own changes still apply.
  assert.equal(place(m).files, "work@2")
  assert.equal(place(m).terminal, `${TOP_LEVEL}@20`)
  assert.equal(m.groups.find((g) => g.id === "custom.mine-1")?.title, "Mine")
})

test("an older editor's full snapshot is read as the person's changes only", () => {
  const input = { views, meta: declared, devMode: true, defaults }
  const base = resolveBaseMenu(input)
  // What the old editor saved after one change (hiding notes): every group and item it saw.
  const snapshot = {
    groups: [
      ...base.groups.map((g) => ({ ...g })),
      // A group of the page's defaults from before the app declared its menu: not the person's.
      { id: "workspace", title: "Workspace", order: 10 },
      { id: "custom.mine-x1", title: "Mine", icon: "star", order: 120 },
    ],
    items: [
      ...base.items.map((i) => ({ id: i.id, groupId: i.groupId, order: i.order, hidden: i.hidden, title: i.title })),
      // The old fallback put unplaced views at the top level: not the person's placement.
      { id: "tools", groupId: TOP_LEVEL, order: 90, title: "Tools" },
      // One the person moved into their own group: kept.
      { id: "surface.gallery", groupId: "custom.mine-x1", order: 3, title: "Components" },
    ].map((i) => (i.id === "notes" ? { ...i, hidden: true, title: "An old title" } : i)),
  }
  const d = fromSnapshot(snapshot, base)
  assert.deepEqual(d, {
    version: NAV_CONFIG_VERSION,
    groups: [{ id: "custom.mine-x1", title: "Mine", icon: "star", parentId: undefined, order: 120 }],
    items: [
      { id: "notes", hidden: true },
      { id: "surface.gallery", groupId: "custom.mine-x1", order: 3 },
    ],
  })
  // The menu reads a snapshot the same way before it is saved again.
  assert.deepEqual(resolveMenu({ ...input, override: snapshot }), resolveMenu({ ...input, override: d }))
  assert.equal(asDeltas(d, base), d)
  // A snapshot of the page's defaults, unchanged, is no change at all.
  const dbase = resolveBaseMenu({ views, meta: noMeta, devMode: true, defaults })
  const plain = {
    groups: dbase.groups,
    items: dbase.items.map((i) => ({ id: i.id, groupId: i.groupId, order: i.order, hidden: i.hidden, title: i.title })),
  }
  assert.deepEqual(fromSnapshot(plain, dbase), { version: NAV_CONFIG_VERSION, groups: [], items: [] })
})

test("the editor names groups by title, with the parent's when two share one", () => {
  const labels = groupLabels([
    { id: "tools", title: "Tools", order: 1 },
    { id: "tools.adv", title: "Advanced", parentId: "tools", order: 1 },
    { id: "ops", title: "Ops", order: 2 },
    { id: "ops.adv", title: "Advanced", parentId: "ops", order: 1 },
  ])
  assert.deepEqual(Object.fromEntries(labels), {
    tools: "Tools",
    "tools.adv": "Tools › Advanced",
    ops: "Ops",
    "ops.adv": "Ops › Advanced",
  })
})

test("the palette leaves out a dev-only module's commands, and a dev-only view's Open, unless in developer mode", () => {
  const mv: MenuView[] = [
    { id: "terminal", title: "Terminal", module: "terminal", menu: true },
    { id: "notes", title: "Notes", module: "notes", menu: true },
    { id: "surface.gallery", title: "Components", module: "surface", menu: true, dev_only: true },
    { id: "surface.settings", title: "Settings", module: "surface", menu: true },
  ]
  const commands = [
    { id: "open.terminal", module: "terminal" },
    { id: "terminal.open", module: "terminal" },
    { id: "open.notes", module: "notes" },
    { id: "notes.new", module: "notes" },
    { id: "open.surface.gallery", module: "surface" },
    { id: "surface.catalog", module: "surface" },
    { id: "shell.run", module: "shell" },
  ]
  const meta: AppMeta = { home: null, menu: null, devOnly: ["terminal"] }
  assert.deepEqual([...paletteHidden(commands, mv, meta, false)].sort(), [
    "open.surface.gallery",
    "open.terminal",
    "terminal.open",
  ])
  assert.deepEqual([...paletteHidden(commands, mv, meta, true)], [])
  // Nothing dev-only: nothing hidden.
  assert.deepEqual([...paletteHidden(commands, mv.slice(0, 2), noMeta, false)], [])
})

test("a pin with no args goes when the menu already shows its view; one with args, or for a hidden item, stays", () => {
  const meta: AppMeta = {
    home: "notes",
    menu: {
      groups: [{ id: "work", title: "Work", order: 1 }],
      items: [
        { view: "files", group: "work", order: 1 },
        { view: "terminal", group: "work", order: 2 },
        { view: "debug", group: "work", order: 3, hidden: true },
      ],
      pins: [
        // The view is in the menu: a second entry for it, dropped.
        { view: "terminal", label: "Terminal pin" },
        // Home shows notes already: dropped too.
        { view: "notes" },
        // Args open a particular place in the view: kept, though files is in the menu.
        { view: "files", args: { tag: "today" }, label: "Today's files" },
        // The app hid the item: the pin is the only entry, kept (label and icon from the view).
        { view: "debug" },
      ],
    },
    devOnly: [],
  }
  const m = resolveMenu({ views, meta, devMode: true, defaults })
  assert.deepEqual(m.pins, [
    { view: "files", args: { tag: "today" }, icon: "folder", label: "Today's files" },
    { view: "debug", icon: "bug", label: "Debug" },
  ])
  // The person's changes count: hiding terminal brings its pin back; un-hiding debug drops its pin.
  const ov = {
    version: NAV_CONFIG_VERSION,
    groups: [],
    items: [
      { id: "terminal", hidden: true },
      { id: "debug", hidden: false },
    ],
  }
  assert.deepEqual(
    resolveMenu({ views, meta, devMode: true, defaults, override: ov }).pins.map((p) => p.view),
    ["terminal", "files"],
  )
  // Without a declaration the page's default pins are left as they were.
  const plain = resolveMenu({
    views,
    meta: noMeta,
    devMode: true,
    defaults: { ...defaults, pins: [{ view: "notes", icon: "notebook", label: "Notes" }] },
  })
  assert.deepEqual(
    plain.pins.map((p) => p.view),
    ["notes"],
  )
})
