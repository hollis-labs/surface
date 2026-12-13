#!/usr/bin/env node
/** Audit real, populated gallery fixtures in two viewports and two palettes.
 * Coverage is gallery specimens only; module states need their own populated fixtures.
 * --record bootstraps a reviewed baseline; --update only shrinks an existing baseline.
 * Every ordinary run fails on new sizes, faces, clipping, names or visible scrollbars.
 * JSON, Markdown and screenshots are written even when the gate fails.
 */
import { spawn, execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { freePort, measure, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"
import { compare, foundationFailures } from "./rendered-contract.mjs"

const root = resolve(import.meta.dirname, "..")
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i < 0 ? fallback : args[i + 1]
}
const out = resolve(option("out", join(tmpdir(), "surface-rendered-audit")))
const baselineFile = join(root, "scripts/rendered-baseline.json")
const record = args.includes("--record"),
  update = args.includes("--update")
const sections = [
  ...readFileSync(join(root, "web/src/gallery/Gallery.tsx"), "utf8").matchAll(/\{ id: "([^"]+)", title: /g),
]
  .map((m) => m[1])
  .filter((x) => x !== "draft")
const widths = [1280, 390],
  palettes = ["blade-runner", "matte-black"]
const dir = mkdtempSync(join(tmpdir(), "surface-rendered-"))
const chrome =
  process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
if (!chrome) throw new Error("No Chrome; set CHROME")
if (!sections.length) throw new Error("No gallery fixtures discovered")
mkdirSync(out, { recursive: true })
let vite, browser, page
const runs = {},
  failures = []
try {
  const port = await freePort(),
    chromePort = await freePort()
  vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--config", "web/vite.gallery.config.ts"], {
    cwd: root,
    env: { ...process.env, GALLERY_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let serverLog = ""
  vite.stdout.on("data", (b) => (serverLog += b))
  vite.stderr.on("data", (b) => (serverLog += b))
  const base = `http://127.0.0.1:${port}`
  try {
    await waitFor(`${base}/gallery.html`)
  } catch (error) {
    throw new Error(`${error.message}\n${serverLog}`)
  }
  browser = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      ...(process.getuid?.() === 0 || process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
      `--remote-debugging-port=${chromePort}`,
      `--user-data-dir=${join(dir, "chrome")}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"], detached: true },
  )
  let browserLog = ""
  browser.stderr.on("data", (chunk) => { browserLog = (browserLog + chunk).slice(-8000) })
  try { page = await openPage(chromePort) } catch (error) {
    throw new Error(`${error.message}; Chrome exit ${browser.exitCode ?? "running"}\n${browserLog}`)
  }
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  // Detector positive and negative control through this exact browser and measurement.
  await page.send("Page.navigate", { url: "about:blank" })
  await page.evaluate(
    `document.body.innerHTML='<main id="control"><span>Known-good text</span><button aria-label="Close"></button></main>';1`,
  )
  const clean = await page.evaluate(`(${measure.toString()})('#control')`)
  if (clean.texts < 1 || Object.keys(clean.issues).length) throw new Error("Audit positive control failed")
  await page.evaluate(`document.querySelector('#control').insertAdjacentHTML('beforeend','<span role="presentation" style="position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">x</span>');1`)
  const presentation = await page.evaluate(`(${measure.toString()})('#control')`)
  if (Object.keys(presentation.issues).length) throw new Error("Intentional Progress presentation node was treated as visible")
  await page.evaluate(
    `document.querySelector('#control').innerHTML='<div style="overflow:hidden;width:80px"><pre style="overflow:auto;width:80px">Long text that is reachable by horizontal scrolling</pre></div>';1`,
  )
  const scrollable = await page.evaluate(`(${measure.toString()})('#control')`)
  if (Object.keys(scrollable.issues).some((issue) => issue.startsWith("clipped-text:")))
    throw new Error("Audit incorrectly classifies reachable scrolled text as clipped")
  await page.evaluate(
    `document.querySelector('#control').innerHTML='<span style="font-size:37px;font-family:fantasy">Bad type</span><button></button><div style="overflow:hidden;width:2px;height:4px;white-space:nowrap">Clipped</div><div class="xterm"><div class="scrollbar vertical"><div class="slider" style="width:14px;height:20px"></div></div></div>';1`,
  )
  const bad = await page.evaluate(`(${measure.toString()})('#control')`)
  if (
    !bad.sizes.includes("37px") ||
    !bad.faces.includes("fantasy") ||
    !Object.keys(bad.issues).some((i) => i.startsWith("clipped-text:")) ||
    !Object.keys(bad.issues).some((i) => i.startsWith("icon-name:")) ||
    !Object.keys(bad.issues).some((i) => i.startsWith("third-party-scrollbar:"))
  )
    throw new Error("Audit negative control failed")
  // Foundation boundary controls: a role size is accepted, an unintended size is rejected, and a shipped
  // palette nested inside a preview is held to the shipped contract rather than the preview's.
  const tokens = ["meta:.75rem", "label:.75rem", "chrome:.8125rem", "body:.875rem", "title:1.0625rem", "heading:1.5rem", "reading:1rem"]
    .map((t) => `--type-${t.split(":")[0]}-size:${t.split(":")[1]}`)
    .join(";")
  await page.evaluate(
    `document.querySelector('#control').innerHTML='<div data-palette="a" data-foundation="mint" style="${tokens}"><span style="font-size:var(--type-reading-size)">Role</span><div data-palette="b" style="${tokens}"><span style="font-size:13px">Shipped</span></div></div>';1`,
  )
  const foundationOk = await page.evaluate(`(${measure.toString()})('#control')`)
  await page.evaluate(
    `document.querySelector('#control').innerHTML='<div data-palette="a" data-foundation="mint" style="${tokens}"><span style="font-size:37px">Unintended</span><div data-palette="b"><span style="font-size:24px">Leaked</span></div></div>';1`,
  )
  const foundationBad = await page.evaluate(`(${measure.toString()})('#control')`)
  if (
    foundationFailures(foundationOk.foundation, "control").length ||
    foundationOk.foundation.sizes.join() !== "16px" ||
    foundationOk.sizes.join() !== "13px" ||
    !foundationBad.foundation.unexpected.includes("37px") ||
    !foundationBad.sizes.includes("24px")
  )
    throw new Error("Audit Foundation control failed")
  writeFileSync(join(out, "detector-controls.json"), JSON.stringify({ clean, bad, foundationOk, foundationBad }, null, 2))
  for (const width of widths)
    for (const palette of palettes)
      for (const section of sections) {
        const key = `${width}/${palette}/${section}`
        await page.send("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        })
        await page.send("Page.navigate", { url: `${base}/gallery.html?theme=dark&palette=${palette}#${section}` })
        let ready = false
        for (let attempt = 0; attempt < 100; attempt++) {
          ready = await page.evaluate(`!!document.querySelector('[data-gallery-section="${section}"]')`)
          if (ready) break
          await sleep(100)
        }
        if (!ready) throw new Error(`${key}: fixture did not render`)
        await page.evaluate("document.fonts.ready.then(()=>true)")
        await sleep(250)
        const result = await page.evaluate(`(${measure.toString()})('[data-gallery-section="${section}"]')`)
        if (result.texts < 1 || result.box.width < 1 || result.box.height < 1) throw new Error(`${key}: blank fixture`)
        runs[key] = result
        failures.push(...foundationFailures(result.foundation, key))
        const folder = join(out, String(width), palette)
        mkdirSync(folder, { recursive: true })
        const shot = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
        writeFileSync(join(folder, `${section}.png`), Buffer.from(shot.data, "base64"))
        console.log(`rendered-audit: ${key}: ${result.texts} text elements`)
      }
  let baseline
  if (existsSync(baselineFile)) baseline = JSON.parse(readFileSync(baselineFile, "utf8"))
  const minimal = Object.fromEntries(
    Object.entries(runs).map(([key, { sizes, faces, issues }]) => [key, { sizes, faces, issues }]),
  )
  const baseRef = option(
    "base",
    process.env.STYLE_BASE_REF ||
      execFileSync("git", ["merge-base", "HEAD", "origin/main"], { cwd: root, encoding: "utf8" }).trim(),
  )
  if (baseRef) {
    // A valid base is mandatory when supplied. Only initial introduction lacks a baseline.
    execFileSync("git", ["rev-parse", "--verify", baseRef], { cwd: root, stdio: "pipe" })
    let previousRaw
    try {
      previousRaw = execFileSync("git", ["show", `${baseRef}:scripts/rendered-baseline.json`], {
        cwd: root,
        encoding: "utf8",
        stdio: "pipe",
      })
    } catch (error) {
      if (
        !String(error.stderr).includes("does not exist") &&
        !String(error.stderr).includes("exists on disk, but not in")
      )
        throw error
    }
    if (previousRaw) {
      const previous = JSON.parse(previousRaw)
      failures.push(...compare(minimal, previous.runs, "base"))
      if (baseline) failures.push(...compare(baseline.runs, previous.runs, "baseline increased"))
    }
  }
  if (record && baseline) throw new Error("Baseline exists; --record cannot replace it. Use --update to shrink debt.")
  if (!baseline && !record)
    throw new Error("Missing rendered baseline; run --record on the reviewed base and commit it")
  if (baseline) failures.push(...compare(minimal, baseline.runs, "working baseline"))
  if (baseline && !update)
    failures.push(...compare(baseline.runs, minimal, "stale debt; run audit:rendered -- --update"))
  if ((record || update) && failures.length === 0)
    writeFileSync(
      baselineFile,
      `${JSON.stringify({ version: 1, coverage: "gallery fixtures only; module seeds pending", widths, palettes, runs: minimal }, null, 2)}\n`,
    )
} catch (error) {
  failures.push(error.message)
} finally {
  page?.close()
  await stopAndRemove([browser, vite], dir)
  writeFileSync(
    join(out, "audit.json"),
    `${JSON.stringify({ coverage: "gallery fixtures only; module seeds pending", runs, failures }, null, 2)}\n`,
  )
  const lines = [
    "# Rendered gallery audit",
    "",
    "Coverage: populated gallery specimens. Module view states are not covered by this job.",
    "",
    "| Fixture | Text elements | Sizes | Faces | Existing issues |",
    "|---|---:|---|---|---|",
    ...Object.entries(runs).map(
      ([key, r]) =>
        `| ${key} | ${r.texts} | ${r.sizes.join(", ")} | ${r.faces.join("; ")} | ${Object.values(r.issues).reduce((a, b) => a + b, 0)} |`,
    ),
    "",
    ...failures.map((f) => `- FAIL: ${f}`),
  ]
  writeFileSync(join(out, "audit.md"), `${lines.join("\n")}\n`)
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exitCode = 1
} else console.log(`rendered-audit: passed ${Object.keys(runs).length} fixtures; artifacts ${out}`)
