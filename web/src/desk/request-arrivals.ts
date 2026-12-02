/**
 * Arrival holding for Requests (DR-024 / design-guide G4):
 * Once the owner is working in a non-empty queue, newly arriving waiting items are held behind an
 * ArrivalMarker instead of prepending into the list and pushing the selected row down. Selection
 * and focus never move until the owner reveals them.
 */

export interface ArrivalState {
  initialized: boolean
  knownIds: ReadonlySet<string>
  heldIds: ReadonlySet<string>
}

export const EMPTY_ARRIVAL_STATE: ArrivalState = {
  initialized: false,
  knownIds: new Set(),
  heldIds: new Set(),
}

export function reconcileRequestArrivals(
  prev: ArrivalState,
  waitingIds: readonly string[],
  { loading, hasSelection }: { loading: boolean; hasSelection: boolean },
): ArrivalState {
  if (loading) return prev
  const currentSet = new Set(waitingIds)

  // First completed load (or queue was completely empty): show everything immediately.
  if (!prev.initialized || prev.knownIds.size === 0 || !hasSelection) {
    return {
      initialized: true,
      knownIds: currentSet,
      heldIds: new Set(),
    }
  }

  const nextKnown = new Set<string>()
  for (const id of prev.knownIds) {
    if (currentSet.has(id)) nextKnown.add(id)
  }

  const nextHeld = new Set<string>()
  for (const id of prev.heldIds) {
    if (currentSet.has(id)) nextHeld.add(id)
  }

  for (const id of waitingIds) {
    if (!nextKnown.has(id) && !nextHeld.has(id)) {
      nextHeld.add(id)
    }
  }

  // If every previously visible item finished, reveal held arrivals immediately so the queue
  // doesn't appear falsely empty while work is waiting.
  if (nextKnown.size === 0 && nextHeld.size > 0) {
    return {
      initialized: true,
      knownIds: currentSet,
      heldIds: new Set(),
    }
  }

  return {
    initialized: true,
    knownIds: nextKnown,
    heldIds: nextHeld,
  }
}

export function revealRequestArrivals(prev: ArrivalState): ArrivalState {
  if (prev.heldIds.size === 0) return prev
  const nextKnown = new Set(prev.knownIds)
  for (const id of prev.heldIds) nextKnown.add(id)
  return {
    initialized: true,
    knownIds: nextKnown,
    heldIds: new Set(),
  }
}
