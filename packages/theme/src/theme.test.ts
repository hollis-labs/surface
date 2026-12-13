import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  checkPalette,
  contrast,
  DEFAULT_PALETTE,
  detectFormat,
  FOUNDATION_PALETTES,
  foundationLook,
  foundationPalette,
  mix,
  PALETTES,
  PICKER_PALETTES,
  paletteById,
  paletteCSS,
  parseHex,
  parseTheme,
  resolveThemePalette,
  SURFACE_DARK,
  SURFACE_LIGHT,
} from "./index.ts"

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

test("Foundation draft palettes: four independent looks, opt-in only, never in a picker or lookup", () => {
  assert.deepEqual(
    FOUNDATION_PALETTES.map((p) => [p.id, p.mode]),
    [
      ["study-15-mint-dark", "dark"],
      ["study-15-mint-light", "light"],
      ["study-15-signal-dark", "dark"],
      ["study-15-signal-light", "light"],
    ],
  )
  for (const p of FOUNDATION_PALETTES) {
    assert.ok(!PALETTES.some((x) => x.id === p.id), `${p.id} is not a shipped palette`)
    assert.ok(!PICKER_PALETTES.some((x) => x.id === p.id), `${p.id} is not offered by the picker`)
    assert.equal(paletteById(p.id), undefined)
    assert.equal(resolveThemePalette(p.id, true).id, DEFAULT_PALETTE.id, `${p.id} resolves to the default, not itself`)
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
    ] as const) {
      assert.match(p[k] ?? "", /^#[0-9a-f]{6}$/, `${p.id}.${k}`)
    }
  }
  assert.equal(foundationLook(FOUNDATION_PALETTES[0] as never), "mint")
  assert.equal(foundationLook(FOUNDATION_PALETTES[3] as never), "signal")
  assert.equal(foundationLook(SURFACE_DARK), undefined)
  assert.equal(foundationPalette("signal", "dark").primaryFill, "#c1a0ff")
})

test("Foundation palettes pass the theme's own contrast pairs and keep the separate roles apart", () => {
  for (const p of FOUNDATION_PALETTES) {
    const fails = checkPalette(p).filter((r) => !r.ok)
    assert.deepEqual(fails, [], `${p.id}: ${fails.map((f) => `${f.pair} ${f.ratio}`).join(", ")}`)
    // Primary (accent) and link are different hues; hover, selection and the primary fill are different colours.
    assert.notEqual(p.primaryFill?.toLowerCase(), p.link?.toLowerCase(), `${p.id}: link is not primary`)
    assert.notEqual(p.hover?.toLowerCase(), p.selection?.toLowerCase(), `${p.id}: hover is not selection`)
    assert.notEqual(p.accent.toLowerCase(), p.hover?.toLowerCase())
    // Text roles read on the final surfaces (WCAG 4.5:1): link, muted and primary label.
    assert.ok(contrast(p.link as string, p.background) >= 4.5, `${p.id}: link on background`)
    assert.ok(contrast(p.link as string, p.card as string) >= 4.5, `${p.id}: link on card`)
    assert.ok(contrast(p.muted as string, p.background) >= 4.5, `${p.id}: stated muted on background`)
    assert.ok(contrast(p.muted as string, p.card as string) >= 4.5, `${p.id}: stated muted on card`)
    assert.ok(contrast(p.primaryFillForeground as string, p.primaryFill as string) >= 4.5, `${p.id}: label on primary`)
    // The focus line (the accent) reads as a mark on every surface it sits on (3:1).
    for (const surface of [p.background, p.card, p.well] as string[]) {
      assert.ok(contrast(p.accent, surface) >= 3, `${p.id}: focus accent on ${surface}`)
    }
  }
})

test("Foundation palettes emit the same --p-* custom properties as any stated palette", () => {
  const css = paletteCSS(foundationPalette("mint", "dark"))
  assert.equal(css["--p-accent"], "#67dfbf")
  assert.equal(css["--p-primary-fill"], "#67dfbf")
  assert.equal(css["--p-primary-fill-fg"], "#072d25")
  assert.equal(css["--p-link"], "#88b7ff")
  assert.equal(css["--p-muted"], "#a0a7b7")
  assert.equal(css["--p-hover"], "#292e38")
  assert.equal(css["--p-agent-1"], "#5ef3cd")
  assert.equal(css["--p-agent-2"], "#b78aff")
  // A palette that does not state them emits none: the theme then follows that palette's own accent.
  assert.equal(paletteCSS(SURFACE_DARK)["--p-agent-1"], undefined)
})

test("Foundation roles in the theme are opt-in: every draft rule is scoped under data-foundation", () => {
  const css = readFileSync(new URL("../../../registry/theme/surface.css", import.meta.url), "utf8")
  const start = css.indexOf("[data-foundation][data-palette] {")
  const end = css.indexOf("@layer base {\n  * {")
  assert.ok(start > 0 && end > start, "the Foundation block is present")
  const block = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, "")
  const selectors = [...block.matchAll(/(^|\})\s*([^{}]+)\{/g)].map((m) => (m[2] ?? "").trim()).filter(Boolean)
  assert.ok(selectors.length >= 5)
  for (const sel of selectors) assert.match(sel, /^\[data-foundation\]/, `unscoped selector: ${sel}`)
  // The one rule outside the block keeps the shipped corner when no preview sets the role.
  assert.match(css, /--radius-md: var\(--sd-control-radius, 6px\);/)
  // No shipped palette or picker entry carries the Foundation roles.
  assert.ok(!PALETTES.some((p) => p.id.startsWith("study-15")))
})

test("Foundation roles are isolated: a nested shipped palette resets every inherited non-colour role", () => {
  const css = readFileSync(new URL("../../../registry/theme/surface.css", import.meta.url), "utf8")
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({
    sel: (m[1] ?? "").trim(),
    props: [...(m[2] ?? "").matchAll(/(--[a-z0-9-]+)\s*:/g)].map((x) => x[1] as string),
  }))
  // Everything a Foundation boundary sets (palette-derived colour rules and the density rules included).
  const set = new Set(
    rules
      .filter((r) => r.sel.startsWith("[data-foundation]") && !r.sel.includes("[data-palette]:not("))
      .flatMap((r) => r.props),
  )
  const guard = rules.find((r) => r.sel === "[data-foundation] [data-palette]:not([data-foundation])")
  assert.ok(guard, "the nested-palette guard exists")
  // Roles every palette boundary already re-derives itself (the .dark / .light token blocks).
  const derived = new Set(
    rules
      .filter(
        (r) =>
          !r.sel.includes("[data-foundation]") && /(^|,\s*)\.(dark|light)\b|\[data-palette\]\.(dark|light)/.test(r.sel),
      )
      .flatMap((r) => r.props),
  )
  const leaks = [...set].filter((p) => !guard.props.includes(p) && !derived.has(p))
  assert.deepEqual(leaks, [], `inherited into a nested shipped palette: ${leaks.join(", ")}`)
})

test("Foundation status text reads at 4.5:1 on its own 15% tint on every surface it can sit on, selected row included", () => {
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
  for (const p of FOUNDATION_PALETTES) {
    const surfaces = [p.background, p.card, p.popover, p.well, p.desk, p.hover] as string[]
    for (const k of ["green", "yellow", "red", "blue", "magenta"] as const) {
      const colour = p[k]
      for (const surface of surfaces) {
        const ratio = contrast(colour, blend(colour, surface, 0.15))
        assert.ok(ratio >= 4.5, `${p.id} ${k} ${colour} on ${surface}: ${ratio.toFixed(2)}`)
      }
    }
  }
  // Only the two light palettes' five status colours differ from the study; dark palettes and every other field are the study's.
  assert.equal(foundationPalette("mint", "dark").green, "#7fd499")
  assert.equal(foundationPalette("signal", "dark").red, "#ff8e89")
  assert.equal(foundationPalette("mint", "light").primaryFill, "#08785e")
  assert.equal(foundationPalette("mint", "light").link, "#2862b7")
  assert.equal(foundationPalette("signal", "light").link, "#236298")
})
