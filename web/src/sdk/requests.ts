import type { ComponentType } from "react"
import type { ObjectRef } from "./objectActions"
import type { Desk, ModuleAPI, ModuleWeb, OpenOptions, ViewProps } from "./types"

export type RequestCategory = "question" | "approval" | "proposal"

export interface RequestAction {
  id: string
  label: string
  primary?: boolean
  danger?: boolean
  /** Reject on failure; the queue keeps the item and offers retry. */
  run: () => Promise<void>
}

/** Domain states remain explicit; done/held are their queue interpretation, not a replacement. */
export interface RequestItem {
  /** Stable source-qualified ID. Existing IDs (e.g. seat:… / proposal:…) remain valid. */
  id: string
  category: RequestCategory
  title: string
  subtitle?: string
  agent: string
  created?: string
  ageText: string
  risk?: string
  status?: string
  done: boolean
  held?: boolean
  outcomeText?: string
  small?: boolean
  ref?: ObjectRef
  data?: unknown
  actions: RequestAction[]
  /** Explicit opt-in: the action eligible for the queue's confirmed Approve all. */
  bulkAction?: string
  expanded?: {
    title: string
    icon?: string
    target?: { view: string; options?: OpenOptions; label: string }
  }
}

export interface RequestRenderProps {
  item: RequestItem
  busy: boolean
  expand: () => void
  /** Queue-owned pending/error handling and refresh; resolves false when the action failed. */
  run: (action: () => Promise<void>) => Promise<boolean>
}

export interface RequestSourceContext {
  api: ModuleAPI
  desk: Desk
  /** Read at use time; config change topics can trigger a fresh load. */
  getSetting: (key: string) => unknown
  notify: (message: string) => void
}

/** One queue instance. State such as recently answered requests belongs here, not in core. */
export interface RequestSourceSession {
  load: (signal: AbortSignal) => Promise<RequestItem[]>
  Renderer: ComponentType<RequestRenderProps>
  Controls?: ComponentType<RequestRenderProps>
  Expanded?: ComponentType<ViewProps & { item: RequestItem }>
  /** For upstream transports without Surface events; must return cleanup. */
  subscribe?: (refresh: () => void) => () => void
  dispose?: () => void
}

export interface RequestSourceDefinition {
  /** Local to the owning module. The host qualifies this as module:id. */
  id: string
  name: string
  categories: readonly RequestCategory[]
  changeTopics: readonly string[]
  /** Optional navigation from a grouped agent header (only when the source is installed). */
  agentTarget?: { view: string; options?: OpenOptions; label: string }
  /** Preserve module-specific incoming links without teaching the queue their argument names. */
  select?: (args: Record<string, unknown>) => string | undefined
  create: (context: RequestSourceContext) => RequestSourceSession
}

export interface BoundRequestSource extends RequestSourceDefinition {
  key: string
  api: ModuleAPI
}

/** Only the intersection of compiled entries and selected server modules contributes anything. */
export function bindRequestSources(
  modules: Record<string, ModuleWeb>,
  selected: readonly string[],
  apiFor: (id: string) => ModuleAPI,
): BoundRequestSource[] {
  const result: BoundRequestSource[] = []
  for (const [module, web] of Object.entries(modules)) {
    if (!selected.includes(module)) continue
    const ids = new Set<string>()
    for (const source of web.requestSources ?? []) {
      if (ids.has(source.id)) throw new Error(`Duplicate request source: ${module}:${source.id}`)
      ids.add(source.id)
      result.push({ ...source, key: `${module}:${source.id}`, api: apiFor(module) })
    }
  }
  return result
}

export function requestAge(iso?: string): string {
  if (!iso) return ""
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms) || ms < 0) return "now"
  const m = Math.round(ms / 60_000)
  if (m < 1) return "now"
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h`
  return `${Math.round(h / 24)}d`
}
