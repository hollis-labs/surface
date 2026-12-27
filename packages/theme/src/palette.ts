import { mix } from "./color.ts"

/**
 * A palette: what a Linux theme says about colour, in one shape. Every theme format reduces to this
 * (Omarchy's colors.toml, base16 / tinted-theming, pywal / wallust, a terminal's 16 colours), and
 * the Surface theme derives every UI token from it in CSS: surfaces, borders, primary, ring,
 * success / warning / error / info, charts.
 */
export interface Palette {
  id: string
  name: string
  mode: "dark" | "light"
  /** Where it came from, in a few words. */
  source?: string
  background: string
  foreground: string
  /** Quiet text and lines; derived from foreground and background when absent. */
  muted?: string
  /** The one colour that says "this": primary buttons, the focus ring, selection marks. */
  accent: string
  /** A second accent for highlights and the far end of a gradient border; cyan when absent. */
  accent2?: string
  /** Selected text and selected rows. */
  selection?: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  orange?: string
  /** Optional stated surface steps (for designed palettes such as Surface Dark and Surface Light). */
  desk?: string
  card?: string
  popover?: string
  well?: string
  border?: string
  /** Hovered or selected row fill (maps to --accent). */
  hover?: string
  /** Inverse primary button fill and label when primary is a neutral foreground step. */
  primaryFill?: string
  primaryFillForeground?: string
  /** The quiet text colour, stated. Without it the theme derives one from the foreground and background. */
  mutedForeground?: string
  /** Link text colour (quiet blue). */
  link?: string
  /** The identity colours of the two agents drawn in a handoff (--sd-agent-1, --sd-agent-2). When a palette
   * leaves them out both follow its accent, so a neutral palette draws neutral orbs. */
  agent1?: string
  agent2?: string
  /** Reference kind families (--kind-*): the colour of a Cite chip, its card's tile and its preview's accents,
   * by what the reference is. Opt-in: a palette that states none keeps neutral chips, and one that states some
   * colours only those families. Colour stays on references, links and code; backgrounds stay neutral. */
  kindRef?: string
  kindTask?: string
  kindForge?: string
  kindFile?: string
  kindKnowledge?: string
  kindAgent?: string
}

/** The CSS custom properties a palette sets (the theme's --p-* inputs), by palette field. */
export const PALETTE_VARS: Record<
  | "background"
  | "foreground"
  | "muted"
  | "accent"
  | "accent2"
  | "selection"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "orange",
  string
> = {
  background: "--p-bg",
  foreground: "--p-fg",
  muted: "--p-muted",
  accent: "--p-accent",
  accent2: "--p-accent-2",
  selection: "--p-selection",
  red: "--p-red",
  green: "--p-green",
  yellow: "--p-yellow",
  blue: "--p-blue",
  magenta: "--p-magenta",
  cyan: "--p-cyan",
  orange: "--p-orange",
}

/** Optional stated surface and role custom properties a designed palette may set. */
export const PALETTE_SURFACE_VARS: Record<
  | "desk"
  | "card"
  | "popover"
  | "well"
  | "border"
  | "hover"
  | "primaryFill"
  | "primaryFillForeground"
  | "link"
  | "mutedForeground"
  | "agent1"
  | "agent2"
  | "kindRef"
  | "kindTask"
  | "kindForge"
  | "kindFile"
  | "kindKnowledge"
  | "kindAgent",
  string
> = {
  desk: "--p-desk",
  card: "--p-card",
  popover: "--p-popover",
  well: "--p-well",
  border: "--p-border",
  hover: "--p-hover",
  primaryFill: "--p-primary-fill",
  primaryFillForeground: "--p-primary-fill-fg",
  link: "--p-link",
  mutedForeground: "--p-muted-fg",
  agent1: "--p-agent-1",
  agent2: "--p-agent-2",
  kindRef: "--p-kind-ref",
  kindTask: "--p-kind-task",
  kindForge: "--p-kind-forge",
  kindFile: "--p-kind-file",
  kindKnowledge: "--p-kind-knowledge",
  kindAgent: "--p-kind-agent",
}

/** The CSS a palette is: its --p-* properties, for a stylesheet or an element's style. The optional
 * colours a palette leaves out come from its own (never from the default palette's): the second
 * accent is its cyan, selection its background a quarter toward the accent, muted its foreground
 * halfway to the background, orange between its red and yellow. Stated surface steps are emitted
 * only when the palette defines them, so legacy 13-colour palettes continue to derive surfaces in CSS. */
export function paletteCSS(p: Palette): Record<string, string> {
  const full = {
    background: p.background,
    foreground: p.foreground,
    accent: p.accent,
    red: p.red,
    green: p.green,
    yellow: p.yellow,
    blue: p.blue,
    magenta: p.magenta,
    cyan: p.cyan,
    accent2: p.accent2 ?? p.cyan,
    selection: p.selection ?? mix(p.background, p.accent, 0.25),
    muted: p.muted ?? mix(p.foreground, p.background, 0.45),
    orange: p.orange ?? mix(p.red, p.yellow, 0.5),
  }
  const out: Record<string, string> = {}
  for (const [field, name] of Object.entries(PALETTE_VARS)) out[name] = full[field as keyof typeof PALETTE_VARS]
  for (const [field, name] of Object.entries(PALETTE_SURFACE_VARS)) {
    const val = p[field as keyof typeof PALETTE_SURFACE_VARS]
    if (val) out[name] = val
  }
  return out
}

/** The type style: sans chrome and body with mono identifiers/figures ("mixed"), or mono everywhere ("mono"). */
export type TypeStyle = "mixed" | "mono"

/**
 * Applies a palette (and, when given, a type style) to an element, the page's root by default. Fields
 * the palette leaves out fall back to the theme's derivation. Light and dark are stated explicitly on
 * the element via its class list (`dark` / `light`) and `data-theme`. Returns a function that removes them.
 */
export function applyPalette(p: Palette, el: HTMLElement = document.documentElement, type?: TypeStyle): () => void {
  const css = paletteCSS(p)
  for (const name of [...Object.values(PALETTE_VARS), ...Object.values(PALETTE_SURFACE_VARS)]) {
    el.style.removeProperty(name)
  }
  for (const [name, v] of Object.entries(css)) el.style.setProperty(name, v)
  el.dataset.palette = p.id
  el.dataset.theme = p.mode
  el.classList.toggle("dark", p.mode === "dark")
  el.classList.toggle("light", p.mode === "light")
  el.style.colorScheme = p.mode
  if (type) el.dataset.type = type
  return () => {
    for (const name of [...Object.values(PALETTE_VARS), ...Object.values(PALETTE_SURFACE_VARS)]) {
      el.style.removeProperty(name)
    }
    delete el.dataset.palette
    delete el.dataset.theme
  }
}
