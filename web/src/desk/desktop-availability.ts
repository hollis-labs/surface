import { useSyncExternalStore } from "react"

const mounted = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export const hasDesktopContribution = (id: string) => (mounted.get(id) ?? 0) > 0
export function useDesktopContribution(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => hasDesktopContribution(id),
    () => false,
  )
}
/** Host-only lifecycle accounting, including StrictMode and multiple page roots. */
export function mountDesktopContribution(id: string): () => void {
  mounted.set(id, (mounted.get(id) ?? 0) + 1)
  for (const fn of listeners) fn()
  return () => {
    const count = (mounted.get(id) ?? 1) - 1
    if (count) mounted.set(id, count)
    else mounted.delete(id)
    for (const fn of listeners) fn()
  }
}
