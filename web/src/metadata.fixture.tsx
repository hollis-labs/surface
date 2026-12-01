import { renderToStaticMarkup } from "react-dom/server"
import { workstreamTemplate } from "../../modules/ops/web/cite"
import { EntityCard as OpsCard } from "../../modules/ops/web/entity-card"
import { citeKinds as opsKinds } from "../../modules/ops/web/refs"
import { EntityCard as RegistryCard } from "../../modules/registry/web/entity-card"
import { citeKinds as registryKinds } from "../../modules/registry/web/refs"
import { agentTemplate } from "../../modules/tether/web/cite"
import { citeKinds as tetherKinds } from "../../modules/tether/web/refs"
import { EntityCard as TrackerCard } from "../../modules/trackers/web/entity-card"
import { entityPresentation } from "./cards/entity-registry"
import { cardRegistry } from "./cards/registry"
import { CardView, registerCard } from "./cards/renderers"
import type { ServerCard } from "./cards/store"
import { citeKindOptions, registry } from "./cite/store"
import { desk } from "./desk/store"
import { installMetadata, selectedModules } from "./metadata"
import type { ModuleWeb } from "./sdk/types"

export * from "./cite/store"
export { resolveCiteSlots } from "./cite/templates"
export { connect } from "./sdk/runtime"
export { cardRegistry }

const compiled: Record<string, ModuleWeb> = {
  ops: {
    views: {},
    citeKinds: opsKinds,
    citeTemplates: { "ops.workstream": workstreamTemplate },
    cards: { "ops.agent": OpsCard, "ops.host": OpsCard, "ops.workstream": OpsCard, "ops.followup": OpsCard },
  },
  registry: { views: {}, citeKinds: registryKinds, cards: { "registry.record": RegistryCard } },
  trackers: { views: {}, cards: { "tracker.item": TrackerCard } },
  tether: { views: {}, citeKinds: tetherKinds, citeTemplates: { "tether.agent": agentTemplate } },
}

export function install(ids: string[]) {
  return installMetadata(
    selectedModules(
      compiled,
      ids.map((id) => ({ id })),
    ),
    registry,
    citeKindOptions,
    {
      register: (kind, version, render) => registerCard(kind, version, (props) => render(props) as React.ReactNode),
      desk,
      api: () => ({
        get: async () => {
          throw Error("unused")
        },
        post: async () => {
          throw Error("unused")
        },
        put: async () => {
          throw Error("unused")
        },
        del: async () => {
          throw Error("unused")
        },
        url: (p) => p,
      }),
      draw: (Component, props) => <Component {...props} />,
    },
  )
}
export const render = (card: ServerCard) => renderToStaticMarkup(<CardView card={card} />)

export const entityTarget = (kind: string, ref: string) =>
  entityPresentation(kind)?.open?.({ id: ref, ref, entity_kind: kind, title: "Test" })
