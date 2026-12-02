/**
 * Module widget registration for the Start board (docs/taste.md §8):
 * A module offers its widgets; an app without that module does not show them.
 */
import { type ComponentType, useMemo, useSyncExternalStore } from "react"
import type { Desk } from "./types"

export interface StartWidgetProps {
  desk: Desk
}

export interface StartWidgetDef {
  id: string
  /** Module id that owns this widget. Hidden automatically if the app does not run that module. */
  module?: string
  order?: number
  component: ComponentType<StartWidgetProps>
}

const registry = new Map<string, StartWidgetDef>()
const listeners = new Set<() => void>()
let snapshot: readonly StartWidgetDef[] = []

function rebuild() {
  snapshot = [...registry.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.id.localeCompare(b.id))
  for (const fn of listeners) fn()
}

export function registerStartWidget(def: StartWidgetDef): () => void {
  registry.set(def.id, def)
  rebuild()
  return () => {
    if (registry.get(def.id) === def) {
      registry.delete(def.id)
      rebuild()
    }
  }
}

export function listStartWidgets(installedModules?: readonly string[]): readonly StartWidgetDef[] {
  if (!installedModules) return snapshot
  const set = new Set(installedModules)
  return snapshot.filter((w) => !w.module || set.has(w.module))
}

export function useStartWidgets(installedModules?: readonly string[]): readonly StartWidgetDef[] {
  const all = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => snapshot,
  )
  return useMemo(() => {
    if (!installedModules) return all
    const set = new Set(installedModules)
    return all.filter((w) => !w.module || set.has(w.module))
  }, [all, installedModules])
}
