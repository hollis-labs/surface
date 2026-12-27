#!/usr/bin/env node
/** Cite chips take their kind family's colour where the palette states kind roles, and only there.
 * Draws the gallery's cite/chip-families specimen (chips carry the data-kind production gives them)
 * in a palette with kind roles (Parchment, Parchment Dark) and in ones without (Graphite, Surface),
 * and reads each chip's computed colours in the browser:
 * - with kind roles: the label is the family's colour (a path chip too: its own path look must not
 *   win), the fill is that colour's tint, and a Markdown link is underlined in the link colour;
 * - without: every chip keeps its neutral look (a path chip unfilled at 85% foreground, the rest
 *   on the accent fill in the foreground) and a Markdown link has no line at rest.
 * Starts its own gallery server.
 *   node scripts/cite-chip-colours.mjs [--out <dir>]
 */
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-cite-chip-colours") : process.argv[arg + 1])
const chrome =
  process.env.CHROME ||
  ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(
    existsSync,
  )
if (!chrome) throw new Error("No Chrome; set CHROME")
const temp = mkdtempSync(join(tmpdir(), "surface-cite-chip-colours-"))
mkdirSync(out, { recursive: true })

const { PARCHMENT, PARCHMENT_DARK } = await import(join(root, "packages/theme/src/palettes.ts"))

/** The family each kind in the specimen is drawn in, and the palette field that colours it. */
const KINDS = {
  artifact: "kindRef",
  "torque.task": "kindTask",
  "forge.pr": "kindForge",
  path: "kindFile",
  "tesseract.key": "kindKnowledge",
  "tether.session": "kindAgent",
}

const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  console.log(`${ok ? "ok" : "FAIL"}: ${name}${ok || detail === undefined ? "" : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(name)
}

let vite, browser, page
try {
  const port = await freePort(),
    cdp = await freePort()
  const galleryEnv = { ...process.env, GALLERY_OUT: join(temp, "site"), NODE_ENV: "development" }
  const viteCli = "node_modules/vite/bin/vite.js"
  const config = ["--config", "web/vite.gallery.config.ts"]
  execFileSync(process.execPath, [viteCli, "build", ...config], { cwd: root, env: galleryEnv, stdio: "ignore" })
  vite = spawn(process.execPath, [viteCli, "preview", ...config, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: root,
    env: galleryEnv,
    stdio: "ignore",
  })
  const base = `http://127.0.0.1:${port}`
  await waitFor(`${base}/gallery.html`)
  browser = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      ...(process.getuid?.() === 0 || process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
      `--remote-debugging-port=${cdp}`,
      `--user-data-dir=${join(temp, "chrome")}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  )
  page = await openPage(cdp)
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 400, deviceScaleFactor: 1, mobile: false })
  const ev = (s) => page.evaluate(s)

  /** Each chip's computed label colour and fill, and what given CSS colours compute to here. */
  const read = (probes) =>
    ev(`(()=>{
      const chips = {}
      for (const c of document.querySelectorAll('[data-gallery-specimen="cite/chip-families"] [data-slot="cite-chip"][data-kind]')) {
        if (c.dataset.state !== 'found' && c.dataset.state !== 'idle' && c.dataset.kind !== 'url') continue
        const s = getComputedStyle(c)
        chips[c.dataset.kind] = { color: s.color, background: s.backgroundColor }
      }
      const a = document.querySelector('[data-gallery-specimen="cite/chip-families"] [data-slot="markdown"] a')
      const as = a && getComputedStyle(a)
      const probe = document.createElement('span')
      document.querySelector('[data-gallery-specimen="cite/chip-families"]').appendChild(probe)
      const computed = {}
      for (const [k, css] of Object.entries(${JSON.stringify(probes)})) {
        probe.style.color = ''; probe.style.color = css; computed[k] = getComputedStyle(probe).color
      }
      probe.remove()
      return { chips, link: as && { color: as.color, line: as.textDecorationLine, lineColor: as.textDecorationColor }, computed }
    })()`)

  const open = async (palette) => {
    await page.navigate(`${base}/gallery.html?specimen=cite/chip-families&palette=${palette}`)
    for (let i = 0; i < 100; i++) {
      if (await ev(`document.querySelectorAll('[data-slot="cite-chip"][data-kind]').length >= 7`)) break
      await sleep(50)
    }
    await sleep(200)
  }

  for (const p of [PARCHMENT, PARCHMENT_DARK]) {
    await open(p.id)
    const probes = Object.fromEntries(Object.entries(KINDS).map(([kind, field]) => [kind, p[field]]))
    probes.link = p.link
    const r = await read(probes)
    writeFileSync(join(out, `${p.id}.json`), JSON.stringify(r, null, 2))
    for (const kind of Object.keys(KINDS)) {
      const chip = r.chips[kind]
      check(`${p.id}: ${kind} chip label is its family colour ${probes[kind]}`, chip?.color === r.computed[kind], chip)
      check(
        `${p.id}: ${kind} chip has its family tint`,
        chip && chip.background !== "rgba(0, 0, 0, 0)" && chip.background !== "transparent",
        chip,
      )
    }
    check(`${p.id}: the Markdown link is in the link colour ${p.link}`, r.link?.color === r.computed.link, r.link)
    check(`${p.id}: the Markdown link is underlined at rest`, r.link?.line === "underline" && r.link?.lineColor !== "rgba(0, 0, 0, 0)", r.link)
  }

  // Palettes without kind roles keep v0.38.0's neutral chips.
  for (const id of ["graphite-light", "graphite-dark", "surface-dark", "surface-light"]) {
    await open(id)
    const r = await read({
      foreground: "var(--foreground)",
      quiet: "color-mix(in oklab, var(--foreground) 85%, transparent)",
      accent: "var(--accent)",
    })
    writeFileSync(join(out, `${id}.json`), JSON.stringify(r, null, 2))
    const path = r.chips.path
    check(
      `${id}: a path chip stays unfilled at 85% foreground`,
      path?.color === r.computed.quiet && path?.background === "rgba(0, 0, 0, 0)",
      { path, want: r.computed.quiet },
    )
    for (const kind of ["artifact", "torque.task", "forge.pr", "tesseract.key", "tether.session"]) {
      const chip = r.chips[kind]
      check(
        `${id}: ${kind} chip stays neutral (foreground on the accent fill)`,
        chip?.color === r.computed.foreground && chip?.background === r.computed.accent,
        { chip, want: [r.computed.foreground, r.computed.accent] },
      )
    }
    check(`${id}: the Markdown link has no line at rest`, r.link?.line === "none", r.link)
  }
} finally {
  page?.close?.()
  await stopAndRemove([browser, vite].filter(Boolean), temp)
}
writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2))
console.log(`cite chip colours: ${checks.length - failures.length}/${checks.length} checks passed; report in ${out}`)
if (failures.length) process.exit(1)
