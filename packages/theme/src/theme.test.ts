import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  checkPalette,
  contrast,
  DEFAULT_PALETTE,
  detectFormat,
  GRAPHITE_DARK,
  GRAPHITE_LIGHT,
  mix,
  PALETTES,
  PICKER_PALETTES,
  paletteById,
  paletteCSS,
  parseHex,
  parseTheme,
  resolveThemePalette,
  SIGNAL_DARK,
  SIGNAL_LIGHT,
  SURFACE_DARK,
  SURFACE_LIGHT,
} from "./index.ts"

/** The palettes drawn as designed looks: Mint (the default) and Signal, each dark and light. */
const LOOKS = [SURFACE_DARK, SURFACE_LIGHT, SIGNAL_DARK, SIGNAL_LIGHT]

const fixture = (f: string) => readFileSync(new URL(`../test/${f}`, import.meta.url), "utf8")

test("Omarchy colors.toml, named keys", () => {
  const p = parseTheme(fixture("tokyo-night.colors.toml"), "Tokyo Night")
  assert.equal(detectFormat(fixture("tokyo-night.colors.toml")), "omarchy")
  assert.deepEqual(
    [p.id, p.mode, p.background, p.foreground, p.accent, p.red, p.cyan, p.orange],
    ["tokyo-night", "dark", "#1a1b26", "#a9b1d6", "#7aa2f7", "#f7768e", "#449dab", "#eb927b"],
  )
})

test("Omarchy colors.toml, the older color0..color15", () => {
  const p = parseTheme(fixture("legacy.colors.toml"), "Gruvbox old")
  assert.deepEqual(
    [p.background, p.red, p.blue, p.accent, p.muted],
    ["#1d2021", "#ea6962", "#7daea3", "#7daea3", "#3c3836"],
  )
})

test("base16 / tinted-theming", () => {
  const text = fixture("dracula.base16.yaml")
  assert.equal(detectFormat(text), "base16")
  const p = parseTheme(text)
  assert.deepEqual(
    [p.id, p.name, p.mode, p.background, p.foreground, p.selection, p.red, p.orange, p.magenta],
    ["dracula", "Dracula", "dark", "#282a36", "#f8f8f2", "#44475a", "#ff5555", "#ffb86c", "#ff79c6"],
  )
})

test("pywal colors.json", () => {
  const text = fixture("wal.colors.json")
  assert.equal(detectFormat(text), "pywal")
  const p = parseTheme(text, "City")
  assert.deepEqual(
    [p.background, p.foreground, p.accent, p.muted, p.mode],
    ["#0b0d10", "#c3c7cb", "#4f6d8a", "#5c6166", "dark"],
  )
})

test("a theme missing a colour is refused, saying which", () => {
  assert.throws(() => parseTheme('background = "#000000"\nforeground = "#ffffff"'), /no blue/)
  assert.throws(() => parseTheme("base00: '#000000'"), /no base05/)
})

test("colour arithmetic", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21)
  assert.equal(mix("#000000", "#ffffff", 0), "#000000")
  assert.equal(mix("#000000", "#ffffff", 1), "#ffffff")
})

test("the shipped palettes: Surface Dark and Surface Light first, legacy palettes kept, every field a colour", () => {
  assert.equal(PALETTES[0]?.id, "surface-dark")
  assert.equal(PALETTES[1]?.id, "surface-light")
  assert.equal(DEFAULT_PALETTE.id, "surface-dark")
  assert.deepEqual(
    PICKER_PALETTES.map((p) => p.id),
    ["surface-dark", "surface-light"],
  )
  assert.ok(paletteById("blade-runner"))
  assert.ok(paletteById("tokyo-night"))
  for (const p of PALETTES) {
    for (const k of [
      "background",
      "foreground",
      "accent",
      "red",
      "green",
      "yellow",
      "blue",
      "magenta",
      "cyan",
    ] as const) {
      assert.match(p[k], /^#[0-9a-f]{6}$/, `${p.id}.${k}`)
    }
    assert.equal(paletteCSS(p)["--p-bg"], p.background)
  }
})

test("Surface Dark and Surface Light emit stated surfaces and pass all WCAG contrast checks", () => {
  for (const p of [SURFACE_DARK, SURFACE_LIGHT]) {
    const css = paletteCSS(p)
    assert.equal(css["--p-desk"], p.desk)
    assert.equal(css["--p-card"], p.card)
    assert.equal(css["--p-popover"], p.popover)
    assert.equal(css["--p-well"], p.well)
    assert.equal(css["--p-border"], p.border)
    assert.equal(css["--p-hover"], p.hover)
    assert.equal(css["--p-primary-fill"], p.primaryFill)
    assert.equal(css["--p-primary-fill-fg"], p.primaryFillForeground)
    assert.equal(css["--p-link"], p.link)
    for (const r of checkPalette(p)) {
      assert.ok(r.ok, `${p.id}: ${r.pair} ${r.ratio} < ${r.min}`)
    }
  }
})

test("resolveThemePalette resolves dark, light, system, and legacy palette ids", () => {
  assert.equal(resolveThemePalette("surface-dark", false).id, "surface-dark")
  assert.equal(resolveThemePalette("surface-light", true).id, "surface-light")
  assert.equal(resolveThemePalette("system", true).id, "surface-dark")
  assert.equal(resolveThemePalette("system", false).id, "surface-light")
  assert.equal(resolveThemePalette("tokyo-night", false).id, "tokyo-night")
  assert.equal(resolveThemePalette("unknown", false).id, "surface-dark")
})

test("every shipped palette's body text reads (4.5:1 on background and card)", () => {
  for (const p of PALETTES) {
    for (const r of checkPalette(p).filter((x) => x.pair.startsWith("text on"))) {
      assert.ok(r.ok, `${p.id}: ${r.pair} ${r.ratio}`)
    }
  }
})

test("a palette's missing colours come from its own, never the default's", () => {
  const p = parseTheme(fixture("wal.colors.json"), "City")
  const css = paletteCSS(p)
  assert.equal(css["--p-accent-2"], p.cyan)
  assert.match(css["--p-selection"] ?? "", /^#[0-9a-f]{6}$/)
  assert.match(css["--p-orange"] ?? "", /^#[0-9a-f]{6}$/)
  assert.equal(Object.keys(css).length, 13)
})

test("the looks: Mint is the default and the picker's pair, Signal and Graphite are kept by id", () => {
  assert.deepEqual(
    LOOKS.map((p) => [p.id, p.mode]),
    [
      ["surface-dark", "dark"],
      ["surface-light", "light"],
      ["signal-dark", "dark"],
      ["signal-light", "light"],
    ],
  )
  assert.equal(SURFACE_DARK.accent, "#67dfbf")
  assert.equal(SURFACE_LIGHT.accent, "#08785e")
  assert.equal(SIGNAL_DARK.accent, "#c1a0ff")
  for (const p of [...LOOKS, GRAPHITE_DARK, GRAPHITE_LIGHT])
    assert.equal(paletteById(p.id), p, `${p.id} is a shipped palette`)
  // The previous default stays reachable by id; nothing else about the picker changed.
  assert.deepEqual([GRAPHITE_DARK.id, GRAPHITE_LIGHT.id], ["graphite-dark", "graphite-light"])
  assert.equal(GRAPHITE_DARK.background, "#111214")
  assert.deepEqual(
    PICKER_PALETTES.map((p) => p.id),
    ["surface-dark", "surface-light"],
  )
  for (const p of LOOKS) {
    // Every colour field is a hex value; the stated surface and role steps are all present.
    for (const k of [
      "desk",
      "card",
      "popover",
      "well",
      "border",
      "hover",
      "primaryFill",
      "primaryFillForeground",
      "link",
      "mutedForeground",
    ] as const) {
      assert.match(p[k] ?? "", /^#[0-9a-f]{6}$/, `${p.id}.${k}`)
    }
  }
})

test("stored preferences keep resolving: every id the picker, the setting default and earlier releases wrote", () => {
  // The settings default and the picker's values.
  assert.equal(resolveThemePalette(undefined, true).id, "surface-dark")
  assert.equal(resolveThemePalette(undefined, false).id, "surface-light")
  assert.equal(resolveThemePalette("surface-dark", false).id, "surface-dark")
  assert.equal(resolveThemePalette("surface-light", true).id, "surface-light")
  assert.equal(resolveThemePalette("system", true).id, "surface-dark")
  assert.equal(resolveThemePalette("system", false).id, "surface-light")
  // The short theme values.
  assert.equal(resolveThemePalette("dark", false).id, "surface-dark")
  assert.equal(resolveThemePalette("light", true).id, "surface-light")
  // Looks chosen by id, the previous default, and every earlier palette.
  assert.equal(resolveThemePalette("signal-light", true).id, "signal-light")
  assert.equal(resolveThemePalette("graphite-dark", false).id, "graphite-dark")
  for (const p of PALETTES) assert.equal(resolveThemePalette(p.id, true).id, p.id, `${p.id} resolves to itself`)
  // An id nobody ships falls back to the default rather than failing.
  assert.equal(resolveThemePalette("study-15-mint-dark", false).id, DEFAULT_PALETTE.id)
  assert.equal(resolveThemePalette("no-such-palette", false).id, DEFAULT_PALETTE.id)
})

test("the looks pass the theme's own contrast pairs and keep the separate roles apart", () => {
  for (const p of LOOKS) {
    const fails = checkPalette(p).filter((r) => !r.ok)
    assert.deepEqual(fails, [], `${p.id}: ${fails.map((f) => `${f.pair} ${f.ratio}`).join(", ")}`)
    // Primary (accent) and link are different hues; hover, selection and the primary fill are different colours.
    assert.notEqual(p.primaryFill?.toLowerCase(), p.link?.toLowerCase(), `${p.id}: link is not primary`)
    assert.notEqual(p.hover?.toLowerCase(), p.selection?.toLowerCase(), `${p.id}: hover is not selection`)
    assert.notEqual(p.accent.toLowerCase(), p.hover?.toLowerCase())
    // Text roles read on the final surfaces (WCAG 4.5:1): link, muted and primary label.
    assert.ok(contrast(p.link as string, p.background) >= 4.5, `${p.id}: link on background`)
    assert.ok(contrast(p.link as string, p.card as string) >= 4.5, `${p.id}: link on card`)
    assert.ok(contrast(p.mutedForeground as string, p.background) >= 4.5, `${p.id}: muted on background`)
    assert.ok(contrast(p.mutedForeground as string, p.card as string) >= 4.5, `${p.id}: muted on card`)
    assert.ok(contrast(p.primaryFillForeground as string, p.primaryFill as string) >= 4.5, `${p.id}: label on primary`)
    // The focus line (the accent) reads as a mark on every surface it sits on (3:1).
    for (const surface of [p.background, p.card, p.well] as string[]) {
      assert.ok(contrast(p.accent, surface) >= 3, `${p.id}: focus accent on ${surface}`)
    }
  }
})

test("the looks emit the stated --p-* properties; palettes that state none emit none, so they derive their own", () => {
  const css = paletteCSS(SURFACE_DARK)
  assert.equal(css["--p-accent"], "#67dfbf")
  assert.equal(css["--p-primary-fill"], "#67dfbf")
  assert.equal(css["--p-primary-fill-fg"], "#072d25")
  assert.equal(css["--p-link"], "#88b7ff")
  assert.equal(css["--p-muted"], "#a0a7b7")
  assert.equal(css["--p-muted-fg"], "#a0a7b7")
  assert.equal(css["--p-hover"], "#292e38")
  assert.equal(css["--p-agent-1"], "#5ef3cd")
  assert.equal(css["--p-agent-2"], "#b78aff")
  for (const p of [GRAPHITE_DARK, GRAPHITE_LIGHT, ...PALETTES.slice(6)]) {
    assert.equal(paletteCSS(p)["--p-agent-1"], undefined, `${p.id}: no agent colour`)
    assert.equal(paletteCSS(p)["--p-muted-fg"], p.mutedForeground, `${p.id}: declared muted text`)
  }
})

test("the base theme states the default look: :root is Surface Dark, bare and in its roles", () => {
  const css = readFileSync(new URL("../../../registry/theme/surface.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  )
  const block = (sel: string) => {
    const at = css.indexOf(`${sel} {`)
    assert.ok(at >= 0, `${sel} block`)
    return css.slice(at, css.indexOf("\n}", at))
  }
  const root = block(":root")
  for (const [name, value] of [
    ["--p-bg", SURFACE_DARK.background],
    ["--p-fg", SURFACE_DARK.foreground],
    ["--p-muted", SURFACE_DARK.muted],
    ["--p-accent", SURFACE_DARK.accent],
    ["--p-accent-2", SURFACE_DARK.accent2],
    ["--p-selection", SURFACE_DARK.selection],
    ["--p-red", SURFACE_DARK.red],
    ["--p-green", SURFACE_DARK.green],
    ["--p-yellow", SURFACE_DARK.yellow],
    ["--p-blue", SURFACE_DARK.blue],
    ["--p-magenta", SURFACE_DARK.magenta],
    ["--p-cyan", SURFACE_DARK.cyan],
  ] as const)
    assert.match(root, new RegExp(`${name}: ${value};`), `${name} in :root is the default palette's`)
  const bare = block(":root:not([data-palette])")
  for (const [name, value] of [
    ["--p-desk", SURFACE_DARK.desk],
    ["--p-card", SURFACE_DARK.card],
    ["--p-popover", SURFACE_DARK.popover],
    ["--p-well", SURFACE_DARK.well],
    ["--p-border", SURFACE_DARK.border],
    ["--p-hover", SURFACE_DARK.hover],
    ["--p-primary-fill", SURFACE_DARK.primaryFill],
    ["--p-primary-fill-fg", SURFACE_DARK.primaryFillForeground],
    ["--p-link", SURFACE_DARK.link],
    ["--p-muted-fg", SURFACE_DARK.mutedForeground],
    ["--p-agent-1", SURFACE_DARK.agent1],
    ["--p-agent-2", SURFACE_DARK.agent2],
  ] as const)
    assert.match(bare, new RegExp(`${name}: ${value};`), `${name} before applyPalette is the default look's`)
  // The roles every palette shares are base values, not an opt-in boundary.
  assert.ok(!css.includes("data-foundation"), "no opt-in Foundation boundary is left")
  assert.match(css, /--radius: 10px;/)
  assert.match(css, /--sd-control-radius: 7px;/)
  assert.match(css, /--type-body-size: 0\.875rem;/)
  assert.match(css, /--type-heading-size: 1\.5rem;/)
  // A palette that states no muted text keeps the derived one (the 13 earlier palettes read as they did).
  assert.match(css, /--muted-foreground: var\(--p-muted-fg, color-mix\(in oklab, var\(--p-fg\) 70%, var\(--p-bg\)\)\);/)
  assert.match(css, /--muted-foreground: var\(--p-muted-fg, color-mix\(in oklab, var\(--p-fg\) 66%, var\(--p-bg\)\)\);/)
})

test("status text reads at 4.5:1 on its own 15% tint on every surface it can sit on, selected row included", () => {
  const blend = (top: string, bottom: string, a: number) => {
    const t = parseHex(top) as number[]
    const b = parseHex(bottom) as number[]
    return `#${t
      .map((v, i) =>
        Math.round((v * a + (b[i] ?? 0) * (1 - a)) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`
  }
  for (const p of LOOKS) {
    const surfaces = [p.background, p.card, p.popover, p.well, p.desk, p.hover] as string[]
    for (const k of ["green", "yellow", "red", "blue", "magenta"] as const) {
      const colour = p[k]
      for (const surface of surfaces) {
        const ratio = contrast(colour, blend(colour, surface, 0.15))
        assert.ok(ratio >= 4.5, `${p.id} ${k} ${colour} on ${surface}: ${ratio.toFixed(2)}`)
      }
    }
  }
  // Only the two light looks' five status colours differ from the study; dark looks and every other field are the study's.
  assert.equal(SURFACE_DARK.green, "#7fd499")
  assert.equal(SIGNAL_DARK.red, "#ff8e89")
  assert.equal(SURFACE_LIGHT.primaryFill, "#08785e")
  assert.equal(SURFACE_LIGHT.link, "#2862b7")
  assert.equal(SIGNAL_LIGHT.link, "#236298")
})

test("kind roles are opt-in: only palettes that state them emit --p-kind-*", async () => {
  const { PARCHMENT, PARCHMENT_DARK } = await import("./index.ts")
  const kinds = [
    "--p-kind-ref",
    "--p-kind-task",
    "--p-kind-forge",
    "--p-kind-file",
    "--p-kind-knowledge",
    "--p-kind-agent",
  ]
  for (const p of [PARCHMENT, PARCHMENT_DARK]) {
    const css = paletteCSS(p)
    for (const k of kinds) assert.match(css[k] ?? "", /^#[0-9a-f]{6}$/, `${p.id} ${k}`)
  }
  for (const p of PALETTES.filter((x) => x.id !== "parchment" && x.id !== "parchment-dark")) {
    const css = paletteCSS(p)
    for (const k of kinds) assert.equal(css[k], undefined, `${p.id} must not state ${k}`)
  }
  assert.equal(paletteById("parchment-dark")?.mode, "dark")
  assert.equal(PARCHMENT.link, "#1d64a0")
})

/** `color-mix(in srgb, top a, transparent)` drawn over `base`, as the browser composites it: in sRGB, channel by channel. */
function over(base: string, top: string, a: number): string {
  const ch = (h: string, i: number) => Number.parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16)
  const out = [0, 1, 2].map((i) => Math.round(ch(base, i) * (1 - a) + ch(top, i) * a))
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`
}

test("sRGB compositing, as CSS draws a tint", () => {
  assert.equal(over("#ffffff", "#000000", 0.5), "#808080")
  assert.equal(over("#f1e4d4", "#195a91", 0), "#f1e4d4")
})

test("Parchment light and dark: chip text and links pass WCAG AA on every surface and on the chip's own tint", async () => {
  const { PARCHMENT, PARCHMENT_DARK } = await import("./index.ts")
  for (const p of [PARCHMENT, PARCHMENT_DARK]) {
    const surfaces = [p.background, p.card, p.popover, p.well, p.hover, p.desk].filter((c): c is string => Boolean(c))
    const kinds = [p.kindRef, p.kindTask, p.kindForge, p.kindFile, p.kindKnowledge, p.kindAgent] as string[]
    for (const k of kinds) {
      for (const s of surfaces) {
        // At rest (9%) and hovered or focused (15%), as registry/theme/surface.css tints a chip
        // (color-mix in srgb over the surface).
        for (const tint of [0, 0.09, 0.15]) {
          const bg = tint ? over(s, k, tint) : s
          assert.ok(contrast(k, bg) >= 4.5, `${p.id} ${k} on ${bg} (${s} + ${tint}): ${contrast(k, bg).toFixed(2)}`)
        }
      }
    }
    for (const s of surfaces) {
      assert.ok(
        contrast(p.link as string, s) >= 4.5,
        `${p.id} link on ${s}: ${contrast(p.link as string, s).toFixed(2)}`,
      )
    }
  }
})
