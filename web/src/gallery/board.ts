// The review board is a preset for the installed starter module, not a way
// to load code. Resolve against this build's catalog before mounting a view.
import { compositionCatalog } from "../sdk/composition"
import { specimenById } from "./catalogue"
import { GALLERY_PALETTES } from "./Gallery"

export type BoardTheme = { palette: string; type: "mixed" | "mono"; theme?: "light" | "dark" | "" }
export type BoardPlacement = { id: string; side: boolean }
export const boardDefaults: BoardPlacement[] = [
  { id: "display/record-and-timeline", side: false },
  { id: "view-kit/status-tones", side: true },
  { id: "cards/card-plan", side: false },
]
// Future catalog additions must not change this version of the preset.
const boardParts = ["surface.shell", "surface.columns", "surface.reference"] as const
export function boardManifest(
  layout = boardDefaults,
  look: BoardTheme = { palette: "surface-dark", type: "mixed" },
  shell: "single" | "desktop" = "single",
) {
  return {
    schema: "surface.app/1",
    preset: "manifold-desk",
    modules: [{ id: "start", version: "0.1.0" }],
    template: "review-board/1",
    shell,
    theme: { palette: look.palette, theme: look.theme ?? ("" as const), type: look.type },
    components: boardParts.map((id) => ({ id, version: compositionCatalog[id].version })),
    layout: layout.map(({ id, side }) => ({ id, side })),
  }
}
export type BoardManifest = ReturnType<typeof boardManifest>

// Reconstruct from known fields. Extra fields, URLs and callbacks never reach
// the runner or a subsequent export.
export function readBoard(text: string): BoardManifest {
  if (text.length > 16384) throw Error("Choose a manifest smaller than 16 KB.")
  let doc: BoardManifest
  try {
    doc = JSON.parse(text)
  } catch {
    throw Error("Choose a Studio manifest in JSON format.")
  }
  if (doc?.schema !== "surface.app/1") throw Error("Expected manifest version surface.app/1.")
  if (doc.preset !== "manifold-desk" || doc.template !== "review-board/1")
    throw Error("This starter supports manifold-desk with review-board/1.")
  if (
    !Array.isArray(doc.modules) ||
    doc.modules.length !== 1 ||
    doc.modules[0]?.id !== "start" ||
    doc.modules[0].version !== "0.1.0"
  )
    throw Error("This starter has the start module at version 0.1.0. Choose a matching preset.")
  if (doc.shell !== "single" && doc.shell !== "desktop") throw Error("Choose the single or desktop shell.")
  const look = doc.theme
  if (!GALLERY_PALETTES.some((p) => p.id === look?.palette))
    throw Error("Unavailable palette. Choose an installed palette in Studio.")
  if (!["light", "dark", ""].includes(look.theme) || !["mixed", "mono"].includes(look.type))
    throw Error("Unsupported theme mode or type style.")
  if (!Array.isArray(doc.components)) throw Error("Missing component requirements.")
  const remaining = new Set<string>(boardParts)
  for (const part of doc.components) {
    if (typeof part?.id !== "string" || !boardParts.some((id) => id === part.id))
      throw Error(`Missing component “${String(part?.id)}”. Install it or remove it in Studio.`)
    if (!remaining.delete(part.id)) throw Error(`Repeated component “${part.id}”.`)
    const installed = compositionCatalog[part.id as keyof typeof compositionCatalog].version
    if (part.version !== installed)
      throw Error(`${part.id} needs v${String(part.version)}. This starter has v${installed}.`)
  }
  if (remaining.size) throw Error(`Missing component declaration for ${[...remaining].join(", ")}.`)
  if (!Array.isArray(doc.layout) || !doc.layout.length || doc.layout.length > 8)
    throw Error("Choose one to eight blocks in Studio.")
  const seen = new Set<string>()
  for (const row of doc.layout) {
    if (typeof row?.id !== "string" || !specimenById(row.id))
      throw Error(`Missing block “${String(row?.id)}”. Choose an installed example in Studio.`)
    if (seen.has(row.id) || typeof row.side !== "boolean") throw Error(`Check the placement of “${row.id}”.`)
    seen.add(row.id)
  }
  return boardManifest(doc.layout, look, doc.shell)
}
