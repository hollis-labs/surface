/** Local contract catalogue. The version is the shape of the binding, independent
 * of the package release. Preview IDs refer to the Surface gallery. The host
 * supplies live values and callbacks, never a function from a saved document. */
export const compositionCatalog = {
  "surface.dashboard": {
    version: 1,
    bindings: ["header", "metrics?", "children", "inspector?"],
    actions: [],
    preview: "display/dashboard",
  },
  "surface.reference": {
    version: 1,
    bindings: ["record", "trigger?", "popup?"],
    actions: ["inspect", "compare?"],
    preview: "display/reference",
  },
  "surface.columns": {
    version: 1,
    bindings: ["main", "side", "registry", "context", "children"],
    actions: [],
    preview: "display/columns",
  },
  "surface.nearby": {
    version: 1,
    bindings: ["label", "targets", "icon?", "side?", "align?", "disabled?", "presentation?", "missBehavior?"],
    actions: ["onChoose", "onHighlight?", "onCancel?", "locate?"],
    preview: "display/nearby",
  },
  "surface.shell": {
    version: 1,
    bindings: ["header", "account", "toolbar", "indicators"],
    actions: ["onNavigate?"],
    preview: "display/shell",
  },
} as const

/** Persist instance keys only. Every host supplies its own authorized values.
 * A missing slot and a withheld slot have the same fallback. */
export type SavedColumns = { version: 1; main: string[]; side: string[] }
export function savedColumns(source: unknown): SavedColumns {
  if (!source || typeof source !== "object") throw Error("Invalid saved columns")
  const input = source as Record<string, unknown>
  if (input.version !== 1 && input.version !== undefined) throw Error("Unsupported columns version")
  const seen = new Set<string>()
  function keys(value: unknown) {
    if (!Array.isArray(value)) throw Error("Expected a column of slot IDs")
    return value.map((item) => {
      // Earlier drafts stored the full slot. Discard all fields except id.
      const id = input.version === undefined && item && typeof item === "object" ? item.id : item
      if (typeof id !== "string" || !id.trim() || seen.has(id)) throw Error("Missing or duplicate slot ID")
      seen.add(id)
      return id
    })
  }
  return { version: 1, main: keys(input.main), side: keys(input.side) }
}

export function bindColumns<T>(source: unknown, resolve: (id: string) => T | undefined, fallback?: () => T) {
  const saved = savedColumns(source)
  function bind(ids: string[]) {
    return ids.flatMap((id) => {
      const value = resolve(id) ?? fallback?.()
      return value === undefined ? [] : [value]
    })
  }
  return { main: bind(saved.main), side: bind(saved.side) }
}
