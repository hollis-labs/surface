import { workstreamTemplate } from "@collection/ops/web/cite"
import { EntityCard as OpsCard } from "@collection/ops/web/entity-card"
import { citeKinds as opsKinds } from "@collection/ops/web/refs"
import { EntityCard as RegistryCard } from "@collection/registry/web/entity-card"
import { citeKinds as registryKinds } from "@collection/registry/web/refs"
import { agentTemplate } from "@collection/tether/web/cite"
import { citeKinds as tetherKinds } from "@collection/tether/web/refs"
import { EntityCard as TrackerCard } from "@collection/trackers/web/entity-card"
import { renderToStaticMarkup } from "react-dom/server"
import { entityPresentation } from "../../../web/src/cards/entity-registry"
import { cardRegistry } from "../../../web/src/cards/registry"
import { CardView, registerCard } from "../../../web/src/cards/renderers"
import type { ServerCard } from "../../../web/src/cards/store"
import { citeKindOptions, registry } from "../../../web/src/cite/store"
import { desk } from "../../../web/src/desk/store"
import { installMetadata, selectedModules } from "../../../web/src/metadata"
import type { ModuleWeb } from "../../../web/src/sdk/types"

export * from "../../../web/src/cite/store"
export { resolveCiteSlots } from "../../../web/src/cite/templates"
export { connect } from "../../../web/src/sdk/runtime"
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
