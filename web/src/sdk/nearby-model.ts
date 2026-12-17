/** One legal destination for a contextual action. The app owns identity, label,
 * icon and whether it is currently allowed; Surface only draws and picks. */
export type NearbyTarget = {
  /** App-owned, stable identity. Execution resolves the choice by this ID. */
  readonly id: string
  readonly label: string
  /** Secondary text, read as the target's description. */
  readonly hint?: string
  /** Present: shown but not choosable, with this reason. */
  readonly disabled?: string
}

/** How the user chose: a short drag released on a target, a pointer click, or the keyboard. */
export type NearbyVia = "drag" | "pointer" | "keyboard"

/** The owning app's answer. Nothing (or `{}`) means done; `rejected` keeps the
 * source in place and shows the reason beside the trigger. */
// biome-ignore lint/suspicious/noConfusingVoidType: a handler that returns nothing has succeeded.
export type NearbyOutcome = void | { rejected?: string }

/** Pointer travel, in CSS pixels, before a press becomes a drag. */
export const DRAG_THRESHOLD = 5

export function isDrag(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD
}

/** Resolve a chosen ID against the targets the app offers *now*. A destination
 * that disappeared or became disabled since the chooser opened is stale. */
export function resolveNearby<T extends NearbyTarget>(
  current: readonly T[],
  id: string,
): { target: T } | { rejected: string } {
  const target = current.find((t) => t.id === id)
  if (!target) return { rejected: "That destination is no longer available." }
  if (target.disabled) return { rejected: target.disabled }
  return { target }
}

/** Roving focus across enabled targets: arrows wrap, Home/End jump. -1 when none are enabled. */
export function stepNearby(targets: readonly NearbyTarget[], from: number, key: string): number {
  const enabled = targets.map((t, i) => (t.disabled ? -1 : i)).filter((i) => i >= 0)
  if (!enabled.length) return -1
  if (key === "Home") return enabled[0]
  if (key === "End") return enabled[enabled.length - 1]
  const at = enabled.indexOf(from)
  const forward = key === "ArrowRight" || key === "ArrowDown"
  const back = key === "ArrowLeft" || key === "ArrowUp"
  if (!forward && !back) return from
  if (at < 0) return forward ? enabled[0] : enabled[enabled.length - 1]
  return enabled[(at + (forward ? 1 : enabled.length - 1)) % enabled.length]
}

/** The destinations an existing object action expands into (its `children`),
 * filtered by each child's own `when`. Structural, so this file has no SDK
 * imports: pass an `ObjectActionDef` and its `ObjectRef`. */
export function actionDestinations<O>(
  action: { readonly children?: readonly { id: string; label: string; when?: (obj: O) => boolean }[] },
  obj: O,
): NearbyTarget[] {
  return (action.children ?? [])
    .filter((child) => (child.when ? child.when(obj) : true))
    .map((child) => ({ id: child.id, label: child.label }))
}
