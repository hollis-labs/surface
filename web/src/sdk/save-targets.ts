import type { ObjectActionContext, ObjectActionDef, ObjectRef } from "./objectActions"
import { sendAfterMenuOutcome } from "./send-action.ts"
import type { ModuleAPI, ModuleWeb } from "./types"

/** The selected owner supplies both presentation and execution. No fallback writes. */
export interface SaveTarget {
  id: string
  label: string
  icon?: string
  when?: (object: ObjectRef) => boolean
  save: (object: ObjectRef, reference: string, context: ObjectActionContext, api: ModuleAPI) => Promise<void>
}

let generation = 0

export function bindSaveTargets(
  modules: Record<string, ModuleWeb>,
  api: (id: string) => ModuleAPI,
  format: (obj: ObjectRef) => string,
) {
  const binding = ++generation
  const targets = new Map<string, { owner: string; target: SaveTarget }>()
  for (const [owner, web] of Object.entries(modules)) {
    if (!web.saveAs) continue
    const target = web.saveAs
    if (!target.id || targets.has(target.id)) throw Error("Missing or duplicate save destination")
    targets.set(target.id, { owner, target })
  }
  let live = true
  function children(obj: ObjectRef): NonNullable<ObjectActionDef["children"]> {
    if (!live) return []
    return [...targets.values()]
      .filter(({ target }) => !target.when || target.when(obj))
      .map(({ owner, target }) => ({
        id: target.id,
        identity: `save:${binding}:${target.id}`,
        label: target.label,
        icon: target.icon,
        run: async (object, ctx) => {
          const enabled = () => live && (!target.when || target.when(object))
          const refused = { status: "failed" as const, reason: "This destination is unavailable." }
          if (!enabled()) return refused
          const ref = format(object)
          return sendAfterMenuOutcome(
            object,
            {
              id: target.id,
              label: target.label,
              async send(item) {
                if (!enabled()) throw Error(refused.reason)
                await target.save(item, ref, ctx, api(owner))
              },
            },
            ref,
            ctx.notify,
          )
        },
      }))
  }
  return {
    children,
    dispose: () => {
      live = false
    },
  }
}
