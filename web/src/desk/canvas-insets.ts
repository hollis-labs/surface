import type { CanvasInsets } from "../sdk/types.ts"

/** Shared edge strips: max per edge, independent of module registration order. */
export function combineCanvasInsets(reservations: Iterable<CanvasInsets>): Required<CanvasInsets> {
  const result = { top: 0, right: 0, bottom: 0, left: 0 }
  for (const reservation of reservations) {
    for (const edge of ["top", "right", "bottom", "left"] as const) {
      const value = reservation[edge] ?? 0
      if (Number.isFinite(value)) result[edge] = Math.max(result[edge], value)
    }
  }
  return result
}
