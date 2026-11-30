/**
 * The wide desk's projection of the server's arrangement onto what is drawn: the active
 * module full frame, other modules' windows kept in the background, floats over the top.
 * The saved tree is not changed; only what the window manager is given.
 */
import type { WindowTree } from "@/components/ui/window-manager"

/** What the projection needs to know about a window. */
export interface ProjectWin {
  id: string
  view: string
  module: string
}

export interface Projection {
  projectedTree: WindowTree
  visibleIds: Set<string>
  backgroundIds: string[]
}

/**
 * Filter a node tree to the window ids in `allowed`, pruning empty stacks and rows. Used so
 * the active module opens full frame by default, while several windows of the active module
 * (a Terminal, a popped-out in-module window) tile together.
 */
export function filterTreeToIds(node: WindowTree["root"], allowed: Set<string>): WindowTree["root"] | null {
  if (node.type === "stack") {
    const wins = (node.wins ?? []).filter((id) => allowed.has(id))
    if (wins.length === 0) return null
    return {
      ...node,
      wins,
      selected: Math.min(node.selected ?? 0, wins.length - 1),
    }
  }
  const children = (node.children ?? []).flatMap((c) => {
    const f = filterTreeToIds(c, allowed)
    return f ? [f] : []
  })
  if (children.length === 0) return null
  if (children.length === 1 && children[0].type === "stack") {
    return { type: "row", children: [{ ...children[0], weight: 100 }] }
  }
  return { ...node, children }
}

/**
 * Project the server's tree to the active module's workspace:
 * - Modules open full frame by default, even when other modules are open in the background.
 * - Selecting or opening a different module replaces the active module full frame.
 * - Several windows of the active module tile together within it.
 * - Floating windows are always drawn, over the tiling. A floating window is never also
 *   tiled: when the focused window floats, the tiling behind it shows the newest tiled
 *   window's module, as it did before the window was floated.
 *
 * `tilingOf` gives a view's tiling ("full" unless the view says "tile").
 */
export function projectActiveModuleTree(
  tree: WindowTree,
  wins: ProjectWin[],
  focus: string,
  layoutMode: "tile" | "float",
  tilingOf: (view: string) => string | undefined,
): Projection {
  if (layoutMode === "float" || wins.length <= 1) {
    return { projectedTree: tree, visibleIds: new Set(wins.map((w) => w.id)), backgroundIds: [] }
  }

  const floatIds = new Set<string>()
  const collectIds = (n: WindowTree["root"]) => {
    if (n.type === "stack") {
      for (const id of n.wins ?? []) floatIds.add(id)
    } else {
      for (const c of n.children ?? []) collectIds(c)
    }
  }
  for (const f of tree.floats ?? []) collectIds(f.root)

  // The window whose module fills the tiling: the focused one if it is tiled, otherwise the
  // newest tiled window. With every window floating, nothing is tiled.
  const tiledWins = wins.filter((w) => !floatIds.has(w.id))
  const focusedWin = wins.find((w) => w.id === focus)
  const baseWin = focusedWin && !floatIds.has(focusedWin.id) ? focusedWin : tiledWins[tiledWins.length - 1]

  // Core utility views ("surface.*") are grouped by view id, so Settings doesn't tile
  // alongside Workflows or Activity unless floated.
  const groupKeyOf = (w: ProjectWin) => (w.module === "surface" ? w.view : w.module)
  const allowedTiled = new Set<string>()
  if (baseWin) {
    const sameModuleWins = tiledWins.filter((w) => groupKeyOf(w) === groupKeyOf(baseWin))
    const moduleTiling = tilingOf(baseWin.view) ?? "full"
    if (moduleTiling === "tile" || sameModuleWins.length > 1) for (const w of sameModuleWins) allowedTiled.add(w.id)
    else allowedTiled.add(baseWin.id)
  }

  const filteredRoot = filterTreeToIds(tree.root, allowedTiled) ?? {
    type: "row" as const,
    children:
      allowedTiled.size > 0
        ? [{ type: "stack" as const, id: "stack-active", wins: [...allowedTiled], selected: 0 }]
        : [],
  }
  const root: WindowTree["root"] =
    filteredRoot.type === "row" ? filteredRoot : { type: "row", children: [filteredRoot] }

  const visibleIds = new Set([...allowedTiled, ...floatIds])
  const backgroundIds = wins.filter((w) => !visibleIds.has(w.id)).map((w) => w.id)

  return {
    projectedTree: tree.floats?.length ? { root, floats: tree.floats } : { root },
    visibleIds,
    backgroundIds,
  }
}
