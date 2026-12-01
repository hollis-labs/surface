import { detectRefs } from "./core/index"
import { registry } from "./store"

/** Detect references using the page's configured kinds, without exposing its registry. */
export function detectCiteRefs(text: string) {
  return detectRefs(text, registry).map((ref) => ({ ...ref, label: registry.get(ref.kind)?.label ?? ref.kind }))
}
