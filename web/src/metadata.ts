import { installEntityCard } from "./cards/entity-registry.ts"
import type { DefaultKindOptions, RefRegistry } from "./cite/core/index.ts"
import { installModuleCiteTemplates } from "./cite/template-registry.ts"
import type { CardProps, Desk, ModuleAPI, ModuleWeb } from "./sdk/types.ts"

/** The compiled code must also be selected by the server's app manifest. */
export function selectedModules(
  compiled: Record<string, ModuleWeb>,
  selected: readonly { id: string }[],
): Record<string, ModuleWeb> {
  return Object.fromEntries(
    selected.filter(({ id }) => Object.hasOwn(compiled, id)).map(({ id }) => [id, compiled[id]]),
  )
}

/** Install one composition; failure rolls back, cleanup revokes retained callbacks. */
export function installMetadata(
  modules: Record<string, ModuleWeb>,
  registry: RefRegistry,
  options: DefaultKindOptions,
  cards: {
    register: (kind: string, version: string, render: (props: Omit<CardProps, "api" | "desk">) => unknown) => () => void
    desk: Desk
    api: (id: string) => ModuleAPI
    draw: (Component: NonNullable<ModuleWeb["cards"]>[string], props: CardProps) => unknown
  },
): () => void {
  const cleanup: (() => void)[] = []
  let live = true
  const dispose = () => {
    live = false
    for (const remove of cleanup.splice(0).reverse()) remove()
  }
  try {
    cleanup.push(installModuleCiteTemplates(modules))
    for (const [id, module] of Object.entries(modules)) {
      for (const kind of module.citeKinds?.(options) ?? []) cleanup.push(registry.register(kind))
      const source = cards.api(id)
      const api: ModuleAPI = {
        get: (...args) => (live ? source.get(...args) : Promise.reject(new Error("Module is no longer selected"))),
        post: (...args) => (live ? source.post(...args) : Promise.reject(new Error("Module is no longer selected"))),
        put: (...args) => (live ? source.put(...args) : Promise.reject(new Error("Module is no longer selected"))),
        del: (...args) => (live ? source.del(...args) : Promise.reject(new Error("Module is no longer selected"))),
        url: (path) => (live ? source.url(path) : ""),
      }
      for (const [key, Component] of Object.entries(module.cards ?? {})) {
        const [kind, version = "1"] = key.split("@")
        if (version === "1") cleanup.push(installEntityCard(kind, Component))
        cleanup.push(
          cards.register(kind, version, ({ respond, ...props }) =>
            live
              ? cards.draw(Component, {
                  ...props,
                  desk: cards.desk,
                  api,
                  respond: (outcome) =>
                    live ? respond(outcome) : Promise.reject(new Error("Module is no longer selected")),
                })
              : null,
          ),
        )
      }
    }
  } catch (error) {
    dispose()
    throw error
  }
  return dispose
}
