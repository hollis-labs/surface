/**
 * The Components window (`surface/gallery`): every registry component in its variants and states,
 * from fixtures. Optional for an app: it needs every registry item installed.
 *
 * Each specimen has an id (`<section>/<name>`, listed in SPECIMENS) and can be drawn on its own:
 * SpecimenView in a page, or mountSpecimen for a page of one specimen that a workbench frames.
 */
import { Gallery } from "./Gallery"

export { SPECIMENS, type SpecimenEntry, specimenById } from "./catalogue"
export { GALLERY_PALETTES, GALLERY_SECTIONS, Gallery } from "./Gallery"
export { Section, Specimen } from "./Specimen"
export { mountSpecimen, type SpecimenMode, type SpecimenParams, SpecimenView, specimenParams } from "./SpecimenView"
export { InPalette } from "./theme"
export const galleryViews = { "surface/gallery": Gallery }
export { type BoardManifest, type BoardPlacement, boardDefaults, boardManifest, readBoard } from "./board"
