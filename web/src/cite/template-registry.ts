import type { ModuleWeb } from "../sdk/types.ts"
import type { CiteTemplate } from "./templates.tsx"

// Keep the registry independent of rendering so contributions can be checked before mounting.
const templates = new Map<string, { template: CiteTemplate }[]>()

/** Register a template; cleanup removes only this registration, even out of order. */
export function registerCiteTemplate(kind: string, template: CiteTemplate): () => void {
  const entry = { template }
  const stack = templates.get(kind) ?? []
  stack.push(entry)
  templates.set(kind, stack)
  return () => {
    const index = stack.indexOf(entry)
    if (index < 0) return
    stack.splice(index, 1)
    if (!stack.length) templates.delete(kind)
  }
}

export function getCiteTemplate(kind: string): CiteTemplate | undefined {
  return templates.get(kind)?.at(-1)?.template
}

/** Install only the selected modules' contributions, atomically rejecting conflicting owners. */
export function installModuleCiteTemplates(modules: Record<string, Pick<ModuleWeb, "citeTemplates">>): () => void {
  const owners = new Map<string, string>()
  for (const [id, module] of Object.entries(modules)) {
    for (const kind of Object.keys(module.citeTemplates ?? {})) {
      if (owners.has(kind)) throw new Error(`Cite template ${kind}: declared by both ${owners.get(kind)} and ${id}`)
      owners.set(kind, id)
    }
  }
  const cleanup = Object.values(modules).flatMap((module) =>
    Object.entries(module.citeTemplates ?? {}).map(([kind, template]) => registerCiteTemplate(kind, template)),
  )
  return () => {
    for (const remove of cleanup.reverse()) remove()
  }
}
