import type { ComponentType } from "react"
import type { CardProps } from "../sdk/types"
import type { EntityCardBodyProps, ModuleEntitySnapshot } from "./EntityCard"

export interface EntityPresentation {
  body: ComponentType<EntityCardBodyProps>
  open?: (entity: ModuleEntitySnapshot) => ModuleEntitySnapshot["open_command"]
  /** Legacy entity payload aliases; ordinary prose scanning remains citeKinds' job. */
  match?: (ref: string) => string | undefined
}

const descriptions = new WeakMap<ComponentType<CardProps>, EntityPresentation>()
const installed = new Map<string, EntityPresentation>()

export function describeEntityCard(component: ComponentType<CardProps>, presentation: EntityPresentation) {
  descriptions.set(component, presentation)
}

/** Called by the existing ModuleWeb.cards installer, never by module import side effects. */
export function installEntityCard(kind: string, component: ComponentType<CardProps>): () => void {
  const presentation = descriptions.get(component)
  if (!presentation) return () => {}
  if (installed.has(kind)) throw new Error(`Entity card already registered: ${kind}`)
  installed.set(kind, presentation)
  let active = true
  return () => {
    if (!active) return
    active = false
    if (installed.get(kind) === presentation) installed.delete(kind)
  }
}

export const entityPresentation = (kind: string) => installed.get(kind)
export function matchEntityKind(ref: string): string | undefined {
  for (const presentation of new Set(installed.values())) {
    const kind = presentation.match?.(ref)
    if (kind && installed.has(kind)) return kind
  }
}
