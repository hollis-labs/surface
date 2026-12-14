/**
 * Surface Foundation: the Study 15 draft palettes (Mint and Signal, each with an independent dark and
 * light mode), as plain palettes for the existing palette API (`applyPalette`).
 *
 * PREVIEW ONLY. These are design proposals awaiting review. They are deliberately not in PALETTES or
 * PICKER_PALETTES, so no picker, stored id or default resolves to them; a preview boundary applies one
 * explicitly with `applyPalette(p, el)` and opts into the Foundation roles in the theme with
 * `data-foundation` (see registry/theme/surface.css, "Foundation preview"). Values are copied verbatim
 * from the study's foundation.json (`variants[].palette`), except the five status colours (red, green,
 * yellow, blue, magenta) of the two LIGHT palettes: they are darkened in OKLab lightness only (same hue
 * and chroma) so status text reads at 4.5:1 on its own 15% tint on every light surface, the selected row
 * included. Study values: Mint light red #c34137, green #277644, yellow #9a5800, blue #2862b7, magenta
 * #b94278; Signal light red #b82f32, green #0b7159, yellow #935300, blue #236298, magenta #a82e69.
 */
import type { Palette } from "./palette.ts"

export type FoundationLook = "mint" | "signal"

export const FOUNDATION_MINT_DARK: Palette = {
  id: "study-15-mint-dark",
  name: "Mint Dark",
  mode: "dark",
  source: "Study 15 design proposal",
  background: "#13161c",
  foreground: "#eef0f5",
  muted: "#a0a7b7",
  accent: "#67dfbf",
  accent2: "#bc9afa",
  selection: "#1e3031",
  red: "#ff8b82",
  green: "#7fd499",
  yellow: "#f8be72",
  blue: "#88b7ff",
  magenta: "#f398b9",
  cyan: "#5ef3cd",
  desk: "#0f1116",
  card: "#191c22",
  popover: "#1e222a",
  well: "#14171d",
  border: "#2c3039",
  hover: "#292e38",
  primaryFill: "#67dfbf",
  primaryFillForeground: "#072d25",
  link: "#88b7ff",
  agent1: "#5ef3cd",
  agent2: "#b78aff",
}

export const FOUNDATION_MINT_LIGHT: Palette = {
  id: "study-15-mint-light",
  name: "Mint Light",
  mode: "light",
  source: "Study 15 design proposal",
  background: "#ffffff",
  foreground: "#1c222e",
  muted: "#525e71",
  accent: "#08785e",
  accent2: "#7846bc",
  selection: "#dfedea",
  red: "#aa2822",
  green: "#166938",
  yellow: "#8c4b00",
  blue: "#1f5aae",
  magenta: "#a22c64",
  cyan: "#009769",
  desk: "#edf0f4",
  card: "#f6f7f9",
  popover: "#ffffff",
  well: "#ffffff",
  border: "#dfe4eb",
  hover: "#e9edf2",
  primaryFill: "#08785e",
  primaryFillForeground: "#ffffff",
  link: "#2862b7",
  agent1: "#009769",
  agent2: "#834be6",
}

export const FOUNDATION_SIGNAL_DARK: Palette = {
  id: "study-15-signal-dark",
  name: "Signal Dark",
  mode: "dark",
  source: "Study 15 design proposal",
  background: "#141417",
  foreground: "#f7f6f8",
  muted: "#b5b3be",
  accent: "#c1a0ff",
  accent2: "#c4a0ff",
  selection: "#2a2635",
  red: "#ff8e89",
  green: "#72d9b6",
  yellow: "#f2c16c",
  blue: "#90c9fa",
  magenta: "#f49ac3",
  cyan: "#62e3c1",
  desk: "#101013",
  card: "#19191d",
  popover: "#202025",
  well: "#16161a",
  border: "#303036",
  hover: "#2c2c32",
  primaryFill: "#c1a0ff",
  primaryFillForeground: "#121316",
  link: "#90c9fa",
  agent1: "#62e3c1",
  agent2: "#c1a0ff",
}

export const FOUNDATION_SIGNAL_LIGHT: Palette = {
  id: "study-15-signal-light",
  name: "Signal Light",
  mode: "light",
  source: "Study 15 design proposal",
  background: "#fcfbfa",
  foreground: "#231f21",
  muted: "#645f67",
  accent: "#7147b5",
  accent2: "#6e44b8",
  selection: "#eae4f1",
  red: "#a91e26",
  green: "#00654e",
  yellow: "#874800",
  blue: "#1c5c91",
  magenta: "#9f2562",
  cyan: "#008c78",
  desk: "#f9f8f7",
  card: "#f6f4f2",
  popover: "#ffffff",
  well: "#fbfaf9",
  border: "#e5e2e0",
  hover: "#eae7e5",
  primaryFill: "#7147b5",
  primaryFillForeground: "#ffffff",
  link: "#236298",
  agent1: "#008c78",
  agent2: "#7147b5",
}

/** The four draft palettes, in review order. */
export const FOUNDATION_PALETTES: readonly Palette[] = [
  FOUNDATION_MINT_DARK,
  FOUNDATION_MINT_LIGHT,
  FOUNDATION_SIGNAL_DARK,
  FOUNDATION_SIGNAL_LIGHT,
]

/** The look (`data-foundation` value) a Foundation palette belongs to, or undefined for any other palette. */
export function foundationLook(p: Palette): FoundationLook | undefined {
  if (!FOUNDATION_PALETTES.includes(p)) return undefined
  return p.id.includes("-signal-") ? "signal" : "mint"
}

/** The Foundation palette for a look and mode. */
export function foundationPalette(look: FoundationLook, mode: "dark" | "light"): Palette {
  const p = FOUNDATION_PALETTES.find((x) => x.id === `study-15-${look}-${mode}`)
  if (!p) throw new Error(`no Foundation palette for ${look} ${mode}`)
  return p
}
