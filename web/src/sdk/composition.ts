/** Local contract catalogue. The version is the shape of the binding, independent
 * of the package release. Preview IDs refer to the Surface gallery. The host
 * supplies live values and callbacks, never a function from a saved document. */
export const compositionCatalog = {
  "surface.dashboard": {
    version: 1,
    bindings: ["header", "metrics?", "children", "inspector?"],
    actions: [],
    preview: "display/widgets",
  },
  "surface.reference": {
    version: 1,
    bindings: ["record", "trigger?", "popup?"],
    actions: ["inspect", "compare?"],
    preview: "cite/card-ready",
  },
  "surface.columns": {
    version: 1,
    bindings: ["main", "side", "registry", "context", "children"],
    actions: [],
    preview: "display/widgets",
  },
  "surface.nearby": {
    version: 1,
    bindings: ["label", "targets", "icon?", "side?", "align?", "disabled?", "presentation?", "missBehavior?"],
    actions: ["onChoose", "onHighlight?", "onCancel?", "locate?"],
    preview: "cite/card-ready",
  },
  "surface.shell": {
    version: 1,
    bindings: ["header", "account", "toolbar", "indicators"],
    actions: ["onNavigate?"],
    preview: "view-kit/view-header",
  },
} as const
