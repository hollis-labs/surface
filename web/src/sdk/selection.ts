import type { ObjectRef } from "./objectActions"
import {
  getSendTargetsVersion,
  onSendTargetsChange,
  sendConfirmedOutcome,
  sendDestinationsFor,
} from "./send-targets.ts"

/** Hosts own pickup and policy. A session belongs to one window and is shared by its views. */
export interface SelectionInput {
  project: string
  source: string
  mode: string
  revision: string | number
  object: ObjectRef
}
export interface SelectionRule {
  id: string
  owner: "owner" | "module"
  priority: number
  reason: string
  when: Partial<Record<"project" | "mode" | "source" | "kind" | "classification", string>>
  menu: string
  target?: string
}
export interface SelectionOptions {
  classify: (item: ObjectRef) => string
  menus: Readonly<Record<string, readonly string[]>>
  fallback: string
  rules: readonly SelectionRule[]
  allowed: (input: SelectionInput, target: string) => boolean
  /** A local hint only. Writes remain behind the host's command policy. */
  remind?: (input: SelectionInput, match: SelectionRule) => void
}

export function collectionReference(collection: ObjectRef, members?: readonly string[]): ObjectRef {
  if (members && (!members.length || members.some((id) => !id.trim()))) throw new Error("Choose a nonempty subset")
  return {
    ...collection,
    meta: {
      ...collection.meta,
      selection: members ? { kind: "subset", ids: [...new Set(members)] } : { kind: "live" },
    },
  }
}

export function createSelectionSession(options: SelectionOptions) {
  const menus = new Map(Object.entries(options.menus).map(([name, ids]) => [name, Object.freeze([...ids])] as const))
  if (!menus.has(options.fallback)) throw new Error("Unknown default menu")
  function validate(input: readonly SelectionRule[]) {
    const ids = new Set<string>()
    return input
      .map((rule) => {
        if (!rule.id || ids.has(rule.id) || !menus.has(rule.menu) || !Number.isFinite(rule.priority))
          throw new Error("Invalid selection rule")
        ids.add(rule.id)
        return Object.freeze({ ...rule, when: Object.freeze({ ...rule.when }) })
      })
      .sort(
        (a, b) =>
          Number(b.owner === "owner") - Number(a.owner === "owner") ||
          b.priority - a.priority ||
          a.id.localeCompare(b.id),
      )
  }
  let rules = validate(options.rules)
  const history: (typeof rules)[] = []
  const listeners = new Set<() => void>()
  let current: SelectionInput | undefined
  let classification = ""
  let disposed = false
  let version = 0
  const evaluate = (input: SelectionInput) => {
    const facts = { ...input, classification, kind: input.object.kind }
    const match = rules.find((r) =>
      Object.entries(r.when).every(([key, value]) => facts[key as keyof SelectionRule["when"]] === value),
    )
    const menu = match?.menu ?? options.fallback
    const places = menus.get(menu) ?? []
    const generation = version
    const registration = getSendTargetsVersion()
    const available = () => sendDestinationsFor(input.object).filter((d) => options.allowed(input, d.target.id))
    const targets = available().map((d) => ({ identity: d.identity, id: d.target.id, label: d.target.label }))
    const candidates = targets.filter((t) => t.id === match?.target)
    const suggested = candidates.length === 1 ? candidates[0] : undefined
    const active = () => !disposed && generation === version && registration === getSendTargetsVersion()
    let pending = false
    async function send(identity = suggested?.identity) {
      const refused = { status: "failed" as const, reason: "Choose an available destination again." }
      if (!identity || !active() || pending || !targets.some((t) => t.identity === identity)) return refused
      const choice = available().find((d) => d.identity === identity)
      if (!choice) return refused
      pending = true
      try {
        return await sendConfirmedOutcome(
          input.object,
          {
            ...choice.target,
            async send(object) {
              const live = active() && available().find((d) => d.identity === identity)
              if (!live) throw new Error(refused.reason)
              await live.target.send(object)
            },
          },
          input.object.id,
        )
      } finally {
        pending = false
      }
    }
    return { input, classification, match, menu, places, targets, suggested, active, send }
  }
  let snapshot: ReturnType<typeof evaluate> | undefined
  function refresh() {
    if (disposed) return
    version++
    snapshot = current && evaluate(current)
    for (const fn of listeners) fn()
  }
  const unsubscribe = onSendTargetsChange(refresh)
  return {
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    getSnapshot: () => snapshot,
    select(next: SelectionInput) {
      if (disposed) throw new Error("Closed selection")
      const same =
        current &&
        current.project === next.project &&
        current.source === next.source &&
        current.object.kind === next.object.kind &&
        current.object.id === next.object.id &&
        current.revision === next.revision
      if (same && current?.mode === next.mode) return snapshot
      const changedMode = current?.project === next.project && current.mode !== next.mode
      if (!same) classification = options.classify(next.object)
      current = { ...next, object: structuredClone(next.object) }
      refresh()
      if (changedMode && snapshot?.match?.when.project === next.project && snapshot.match.when.mode === next.mode)
        options.remind?.(current, snapshot.match)
      return snapshot
    },
    setRules(next: readonly SelectionRule[]) {
      const validated = validate(next)
      history.push(rules)
      rules = validated
      refresh()
    },
    undo() {
      const prior = history.pop()
      if (!prior) return false
      rules = prior
      refresh()
      return true
    },
    refresh,
    clear() {
      current = undefined
      refresh()
    },
    dispose() {
      disposed = true
      unsubscribe()
      listeners.clear()
      current = undefined
      snapshot = undefined
      history.length = 0
    },
  }
}
