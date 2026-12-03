/**
 * One gallery specimen on its own, at the width it is given: what a workbench frames, one iframe per
 * specimen, palette and width.
 *
 *   <page>?specimen=<id>&palette=<palette id>&theme=light|dark&type=mixed|mono
 *
 * `specimen` is a catalogue id (catalogue.ts). `palette` is one of GALLERY_PALETTES (the default palette
 * when absent or unknown). `theme` is the mode, the `dark` class and colour scheme; it follows the
 * palette's own mode when absent. `type` is the type style, mixed by default.
 *
 * In this repository it is gallery.html?specimen=…; an app builds its own page with mountSpecimen
 * (registry/README.md, "One specimen on its own page"). The page tells a page that frames it the
 * specimen's height with postMessage ({ source: "surface-gallery", specimen, height }), so the frame can
 * fit it. Nothing is stored.
 */
import { applyPalette, PALETTES, type Palette, type TypeStyle } from "@hollis-labs/surface-theme"
import { StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { specimenById } from "./catalogue"
import { GALLERY_PALETTES, SECTIONS } from "./Gallery"
import { SpecimenFocus } from "./Specimen"
import { ThemeChoice } from "./theme"

export type SpecimenMode = "light" | "dark"

export interface SpecimenParams {
  /** The catalogue id; "" when the page was given none. */
  id: string
  palette: Palette
  /** The mode asked for; absent to follow the palette's. */
  theme?: SpecimenMode
  type: TypeStyle
}

/** Reads a specimen page's query string (`?specimen=&palette=&theme=&type=`). */
export function specimenParams(search: string): SpecimenParams {
  const q = new URLSearchParams(search)
  const theme = q.get("theme")
  return {
    id: q.get("specimen") ?? "",
    palette: GALLERY_PALETTES.find((p) => p.id === q.get("palette")) ?? (PALETTES[0] as Palette),
    theme: theme === "light" || theme === "dark" ? theme : undefined,
    type: q.get("type") === "mono" ? "mono" : "mixed",
  }
}

/** Puts a palette, a mode and a type style on an element. Returns a function that takes them off. */
function applyLook(el: HTMLElement, palette: Palette, mode: SpecimenMode, type: TypeStyle) {
  const undo = applyPalette(palette, el, type)
  el.classList.toggle("dark", mode === "dark")
  el.classList.toggle("light", mode === "light")
  el.dataset.theme = mode
  el.style.colorScheme = mode
  return undo
}

/**
 * Draws one specimen, alone, filling its container: the specimen's section is drawn in a hidden tree
 * with only that specimen shown, so it keeps the state and context it has in the gallery.
 */
export function SpecimenView({
  id,
  palette = PALETTES[0] as Palette,
  theme,
  type = "mixed",
  onHeight,
}: {
  id: string
  palette?: Palette
  /** The mode; the palette's own when absent. */
  theme?: SpecimenMode
  type?: TypeStyle
  /** Told the specimen's height in CSS pixels whenever it changes. */
  onHeight?: (height: number) => void
}) {
  const entry = specimenById(id)
  const section = entry && SECTIONS.find((s) => s.id === entry.section)
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  // A Theme specimen can change the palette or the type style, as it can in the gallery.
  const [chosen, setChosen] = useState({ palette, type })
  useEffect(() => setChosen({ palette, type }), [palette, type])
  const choice = useMemo(
    () => ({
      palette: chosen.palette,
      type: chosen.type,
      setPalette: (p: Palette) => setChosen((c) => ({ ...c, palette: p })),
      setType: (t: TypeStyle) => setChosen((c) => ({ ...c, type: t })),
    }),
    [chosen],
  )
  const box = useRef<HTMLDivElement>(null)
  const mode = theme ?? chosen.palette.mode
  useLayoutEffect(() => {
    if (!box.current) return
    return applyLook(box.current, chosen.palette, mode, chosen.type)
  }, [chosen, mode])
  const pad = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = pad.current
    if (!el || !onHeight) return
    const tell = () => onHeight(Math.ceil(el.getBoundingClientRect().height))
    tell()
    const watch = new ResizeObserver(tell)
    watch.observe(el)
    return () => watch.disconnect()
  }, [onHeight])
  const focus = useMemo(() => ({ id, target }), [id, target])
  return (
    <ThemeChoice.Provider value={choice}>
      <div
        ref={box}
        data-gallery-specimen-view={id}
        className="@container h-full min-h-0 overflow-auto bg-background text-foreground"
      >
        <div ref={pad} className="p-4">
          {section ? (
            <div ref={setTarget} />
          ) : (
            <Empty data-gallery-specimen-missing={id}>
              <EmptyHeader>
                <EmptyTitle>No such specimen</EmptyTitle>
                <EmptyDescription>
                  {id ? `The gallery has no specimen "${id}".` : "No specimen was asked for (?specimen=<id>)."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
        {section && (
          <div hidden>
            <SpecimenFocus.Provider value={focus}>
              <section.draw />
            </SpecimenFocus.Provider>
          </div>
        )}
      </div>
    </ThemeChoice.Provider>
  )
}

/**
 * The page of one specimen: reads the query string, puts the palette, mode and type style on the
 * document (so what a specimen opens over the page, a dialog or a menu, is drawn in them too) and
 * draws the specimen into `root`. A page that frames this one is told its height.
 */
export function mountSpecimen(root: HTMLElement, search: string = window.location.search) {
  const p = specimenParams(search)
  applyLook(document.documentElement, p.palette, p.theme ?? p.palette.mode, p.type)
  const onHeight =
    window.parent === window
      ? undefined
      : (height: number) => window.parent.postMessage({ source: "surface-gallery", specimen: p.id, height }, "*")
  createRoot(root).render(
    <StrictMode>
      <SpecimenView id={p.id} palette={p.palette} theme={p.theme} type={p.type} onHeight={onHeight} />
    </StrictMode>,
  )
}
