import assert from "node:assert/strict"
import test from "node:test"
import { projectActiveModuleTree } from "./project.ts"

type Tree = Parameters<typeof projectActiveModuleTree>[0]
type Node = Tree["root"]

const tilingOf = (view: string) => (view === "terminal" ? "tile" : "full")

/** Every window id and stack id in a projected tree, root and floats, in drawing order. */
function ids(tree: Tree): string[] {
  const out: string[] = []
  const walk = (n: Node) => {
    if (n.type === "stack") {
      if (n.id) out.push(n.id)
      out.push(...(n.wins ?? []))
    } else for (const c of n.children ?? []) walk(c)
  }
  walk(tree.root)
  for (const f of tree.floats ?? []) {
    out.push(f.id)
    walk(f.root)
  }
  return out
}

const tiled = (id: string): Node => ({ type: "stack", id: `stack-${id}`, wins: [id], selected: 0 })
const float = (id: string, n = 0) => ({
  id: `float-${id}-${n}`,
  rect: { x: 56, y: 40, w: 680, h: 460 },
  root: { type: "row" as const, children: [tiled(id)] },
})

test("a floated focused window is drawn once, over the newest tiled window (saved state from the report)", () => {
  // GET /api/desk after "Float Agents" on a two-window tiled desk.
  const tree: Tree = {
    root: {
      type: "row",
      children: [{ type: "stack", id: "stack-bg-start-1", weight: 20, wins: ["start-1"], selected: 0 }],
    },
    floats: [float("agents-3")],
  }
  const wins = [
    { id: "start-1", view: "start", module: "start" },
    { id: "agents-3", view: "agents", module: "agents" },
  ]
  const p = projectActiveModuleTree(tree, wins, "agents-3", "tile", tilingOf)
  const all = ids(p.projectedTree)
  assert.equal(new Set(all).size, all.length, `duplicate id in ${all.join(",")}`)
  assert.deepEqual([...p.visibleIds].sort(), ["agents-3", "start-1"])
  assert.deepEqual(p.backgroundIds, [])
  assert.deepEqual(p.projectedTree.floats, tree.floats)
})

test("with every window floating the tiling is empty and nothing is duplicated", () => {
  const tree: Tree = { root: { type: "row", children: [] }, floats: [float("a"), float("b", 1)] }
  const wins = [
    { id: "a", view: "agents", module: "agents" },
    { id: "b", view: "chat", module: "chat" },
  ]
  const p = projectActiveModuleTree(tree, wins, "b", "tile", tilingOf)
  assert.deepEqual(p.projectedTree.root, { type: "row", children: [] })
  assert.deepEqual([...p.visibleIds].sort(), ["a", "b"])
})

test("a floated focused window leaves the newest tiled module full frame and the rest in the background", () => {
  const ws = ["s", "c1", "c2", "r", "t1", "t2", "x"]
  const wins = [
    { id: "s", view: "start", module: "start" },
    { id: "c1", view: "chat", module: "chat" },
    { id: "c2", view: "chat", module: "chat" },
    { id: "r", view: "surface.requests", module: "surface" },
    { id: "t1", view: "terminal", module: "terminal" },
    { id: "t2", view: "terminal", module: "terminal" },
    { id: "x", view: "surface.settings", module: "surface" },
  ]
  const tree: Tree = {
    root: { type: "row", children: ws.filter((id) => id !== "r").map(tiled) },
    floats: [float("r")],
  }
  const p = projectActiveModuleTree(tree, wins, "r", "tile", tilingOf)
  const all = ids(p.projectedTree)
  assert.equal(new Set(all).size, all.length, `duplicate id in ${all.join(",")}`)
  // The newest tiled window is Settings: alone, full frame, with Requests floating over it.
  assert.deepEqual([...p.visibleIds].sort(), ["r", "x"])
  assert.deepEqual(p.backgroundIds, ["s", "c1", "c2", "t1", "t2"])
})

test("a tiled focused window still fills the frame, and its module's windows tile together", () => {
  const wins = [
    { id: "s", view: "start", module: "start" },
    { id: "c1", view: "chat", module: "chat" },
    { id: "c2", view: "chat", module: "chat" },
    { id: "f", view: "agents", module: "agents" },
  ]
  const tree: Tree = { root: { type: "row", children: ["s", "c1", "c2"].map(tiled) }, floats: [float("f")] }
  const one = projectActiveModuleTree(tree, wins, "s", "tile", tilingOf)
  assert.deepEqual([...one.visibleIds].sort(), ["f", "s"])
  const two = projectActiveModuleTree(tree, wins, "c2", "tile", tilingOf)
  assert.deepEqual([...two.visibleIds].sort(), ["c1", "c2", "f"])
  assert.deepEqual(two.backgroundIds, ["s"])
})

test("launch destinations sharing an engine each take the full frame", () => {
  const wins = ["work", "work.content", "work.writer"].map((view) => ({ id: view, view, module: "work" }))
  const tree: Tree = { root: { type: "row", children: wins.map((w) => tiled(w.id)) } }
  for (const w of wins) {
    assert.deepEqual([...projectActiveModuleTree(tree, wins, w.id, "tile", tilingOf).visibleIds], [w.id])
  }
})

test("no window is ever drawn twice, whichever window has the focus", () => {
  const wins = [
    { id: "a", view: "agents", module: "agents" },
    { id: "b", view: "agents", module: "agents" },
    { id: "c", view: "chat", module: "chat" },
    { id: "t", view: "terminal", module: "terminal" },
  ]
  const floatings: string[][] = [[], ["a"], ["b"], ["a", "c"], ["t"], ["a", "b", "c", "t"]]
  for (const floated of floatings) {
    const tree: Tree = {
      root: { type: "row", children: wins.filter((w) => !floated.includes(w.id)).map((w) => tiled(w.id)) },
      floats: floated.map((id, n) => float(id, n)),
    }
    for (const focus of [...wins.map((w) => w.id), ""]) {
      const all = ids(projectActiveModuleTree(tree, wins, focus, "tile", tilingOf).projectedTree)
      assert.equal(new Set(all).size, all.length, `floated ${floated} focus ${focus}: ${all.join(",")}`)
    }
  }
})

test("float layout and a single window are drawn as saved", () => {
  const tree: Tree = { root: { type: "row", children: [tiled("a")] }, floats: [float("b")] }
  const wins = [
    { id: "a", view: "agents", module: "agents" },
    { id: "b", view: "chat", module: "chat" },
  ]
  assert.equal(projectActiveModuleTree(tree, wins, "b", "float", tilingOf).projectedTree, tree)
  assert.equal(projectActiveModuleTree(tree, wins.slice(0, 1), "a", "tile", tilingOf).projectedTree, tree)
})
