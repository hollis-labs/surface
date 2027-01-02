#!/usr/bin/env node
/** The gallery's specimen addresses, in the browser. Checks that:
 * - every `data-gallery-specimen` the full gallery draws is in the catalogue (web/src/gallery/catalogue.ts),
 *   under its own tab, and drawn once;
 * - every catalogue entry draws alone on gallery.html?specimen=<id>: its id is in the page, it has a size
 *   and something in it, nothing else of the gallery shows, and the page logs no error;
 * - an unknown id draws the "No such specimen" state (the control for the check above).
 * Starts its own gallery server.
 *   node scripts/gallery-specimens.mjs [--out <dir>]
 * Writes report.json to --out. Any failed assertion fails the process.
 */
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-gallery-specimens-check") : process.argv[arg + 1])
const chrome =
  process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
if (!chrome) throw new Error("No Chrome; set CHROME")
const temp = mkdtempSync(join(tmpdir(), "surface-gallery-specimens-"))
mkdirSync(out, { recursive: true })

const { SPECIMENS } = await import(join(root, "web/src/gallery/catalogue.ts"))
const catalogued = new Set(SPECIMENS.map((s) => s.id))
const sections = [...new Set(SPECIMENS.map((s) => s.section))]

const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  if (!ok) failures.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`)
  return !!ok
}

let vite, browser, page
let serverLog = ""
const errors = []
try {
  const port = await freePort(),
    cdp = await freePort()
  // A static bundle keeps hot reload from replacing documents during the catalogue sweep.
  // Keep React's development diagnostics so invalid DOM composition still fails the check.
  const galleryEnv = { ...process.env, GALLERY_OUT: join(temp, "site"), NODE_ENV: "development" }
  const viteCli = "node_modules/vite/bin/vite.js"
  const config = ["--config", "web/vite.gallery.config.ts"]
  execFileSync(process.execPath, [viteCli, "build", ...config], { cwd: root, env: galleryEnv, stdio: "inherit" })
  vite = spawn(process.execPath, [viteCli, "preview", ...config, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: root,
    env: galleryEnv,
    stdio: ["ignore", "pipe", "pipe"],
  })
  for (const stream of [vite.stdout, vite.stderr]) stream.on("data", (b) => (serverLog = (serverLog + b).slice(-8000)))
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
      `--remote-debugging-port=${cdp}`,
      `--user-data-dir=${join(temp, "chrome")}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  )
  page = await openPage(cdp, {
    onEvent(method, params) {
      if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text)
      if (method === "Runtime.consoleAPICalled" && params.type === "error")
        errors.push(params.args.map((a) => a.value ?? a.description ?? "").join(" "))
      if (method === "Log.entryAdded" && params.entry.level === "error") errors.push(`${params.entry.text} ${params.entry.url ?? ""}`)
    },
  })
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  await page.send("Log.enable")
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  const ev = (s) => page.evaluate(s)
  const until = async (s, tries = 200) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(50)
    }
    return false
  }

  // The full gallery: each tab's specimens are catalogued, under that tab, and drawn once.
  const drawn = new Map()
  for (const section of sections) {
    await page.navigate(`${base}/gallery.html?theme=dark&palette=blade-runner#${section}`)
    const sel = `[data-gallery-section="${section}"]`
    check(`${section}: tab renders`, await until(`!!document.querySelector('${sel} [data-gallery-specimen]')||!!document.querySelector('${sel} button')`))
    // Workflows keeps its one specimen behind its Golden Samples switch.
    if (section === "workflows")
      await ev(`[...document.querySelectorAll('${sel} button')].find((b)=>b.textContent.includes('Golden Samples'))?.click()`)
    await until(`!!document.querySelector('${sel} [data-gallery-specimen]')`)
    await sleep(150)
    const ids = await ev(`[...document.querySelectorAll('${sel} [data-gallery-specimen]')].map((e)=>e.dataset.gallerySpecimen)`)
    check(`${section}: draws specimens`, ids.length > 0, ids.length)
    for (const id of ids) drawn.set(id, (drawn.get(id) ?? 0) + 1)
    const stray = ids.filter((id) => !catalogued.has(id))
    check(`${section}: every drawn id is in the catalogue`, stray.length === 0, stray)
    const elsewhere = ids.filter((id) => !id.startsWith(`${section}/`))
    check(`${section}: every drawn id is under its tab`, elsewhere.length === 0, elsewhere)
  }
  const twice = [...drawn].filter(([, n]) => n > 1).map(([id]) => id)
  check("no id is drawn twice", twice.length === 0, twice)
  const undrawn = [...catalogued].filter((id) => !drawn.has(id))
  check("every catalogue entry is drawn in the full gallery", undrawn.length === 0, undrawn)

  // The control for the error check: an error the page logs is seen.
  errors.length = 0
  await ev(`console.error("gallery-specimens control"); true`)
  await sleep(100)
  check("a console error is caught (control)", errors.some((e) => e.includes("gallery-specimens control")), errors)

  // Every specimen alone.
  const alone = {}
  for (const { id } of SPECIMENS) {
    errors.length = 0
    await page.navigate(`${base}/gallery.html?specimen=${encodeURIComponent(id)}&palette=blade-runner`)
    const sel = `[data-gallery-specimen-view] [data-gallery-specimen="${id}"]`
    const found = await until(`(()=>{const e=document.querySelector('${sel}'); return !!e && e.getBoundingClientRect().height>0})()`)
    await sleep(100)
    const got = await ev(`(()=>{const e=document.querySelector('${sel}'); if(!e) return null; const r=e.getBoundingClientRect()
      return {width:r.width,height:r.height,text:e.innerText.trim().length,nodes:e.querySelectorAll('*').length,
        others:document.querySelectorAll('[data-gallery-specimen]').length,
        sections:[...document.querySelectorAll('section h2')].filter((h)=>h.getBoundingClientRect().height>0).length,
        missing:!!document.querySelector('[data-gallery-specimen-missing]')}})()`)
    alone[id] = { ...got, errors: [...errors] }
    if (!check(`${id}: draws alone`, found && got && got.width > 0 && got.height > 0 && (got.text > 0 || got.nodes > 0), got)) continue
    check(`${id}: nothing else of the gallery shows`, got.others === 1 && got.sections === 0 && !got.missing, got)
    check(`${id}: no console errors`, errors.length === 0, errors)
  }

  // Tab to an unselected row. Resizing must preserve the actual keyboard
  // target, and opening the detail must leave Back immediately usable.
  await page.navigate(`${base}/gallery.html?specimen=display/sidebar-and-foot-line`)
  const stackButton = `[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Stack")`
  const secondRow = 'document.querySelectorAll("[data-slot=sidebar-body] button[data-slot=item]")[1]'
  const atRow = `document.activeElement === ${secondRow} && document.activeElement.matches(":focus-visible")`
  const isStacked = '!!document.querySelector("[data-narrow=stack]")'
  const key = async (key, windowsVirtualKeyCode) => {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode, text: key === "Enter" ? "\r" : "" })
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode })
  }
  const resize = (width) => page.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false })
  if (check("sidebar: stack demo ready", await until(`!!${stackButton} && !!${secondRow}`))) {
    await ev(`${stackButton}.click()`)
    for (let i = 0; i < 24 && !(await ev(atRow)); i++) await key("Tab", 9)
    check("sidebar: row reachable by keyboard", await ev(atRow))
    await resize(390)
    check("sidebar: shrinking keeps the active row", await until(`${isStacked} && ${atRow}`))
    await key("Enter", 13)
    check("sidebar: detail focuses Back", await until('document.activeElement.matches("button:focus-visible") && document.activeElement.textContent.trim() === "Queue"'))
    await key("Enter", 13)
    check("sidebar: Back returns to the row", await until(atRow))
    await resize(1280)
    check("sidebar: widening keeps the active row", await until(`!${isStacked} && ${atRow}`))

    // A closed desktop preference must not displace an active stacked row.
    const toggleSidebar = async () => {
      for (const type of ["keyDown", "keyUp"]) {
        await page.send("Input.dispatchKeyEvent", { type, key: "b", code: "KeyB", modifiers: 2, windowsVirtualKeyCode: 66 })
      }
    }
    const listVisible = `${secondRow}.getBoundingClientRect().width > 0`
    await toggleSidebar()
    check("sidebar: close on desktop", await until(`!(${listVisible})`))
    await resize(390)
    await until(isStacked)
    if (!(await ev(listVisible))) await toggleSidebar()
    check("sidebar: return to list on narrow", await until(atRow))
    await resize(1280)
    check("sidebar: active list takes precedence on expansion", await until(`!${isStacked} && ${atRow} && ${listVisible}`))
    await resize(390)
    await until(isStacked)
    await key("Enter", 13)
    await until(`!(${listVisible})`)
    await resize(1280)
    check("sidebar: detail expansion restores the closed preference", await until(`!${isStacked} && !(${listVisible})`))
  }

  // A plain record name must fit its intrinsic width after the held-change
  // indicator goes away. A keyboard user must be able to undo expansion.
  await page.navigate(`${base}/gallery.html?specimen=display/record-and-timeline`)
  const edit = 'document.querySelector("[data-slot=inline-edit] button")'
  const fold = 'document.querySelector("[data-slot=timeline-fold] button")'
  if (check("record: editor and history ready", await until(`!!${edit} && !!${fold}`))) {
    await ev(`[...document.querySelectorAll("button")].find(b => b.textContent === "Reset title").click()`)
    await until('!document.querySelector("[data-slot=held-change]")')
    await ev("document.fonts.ready")
    check("record: name fits without the held marker", await ev(`(()=>{
      const text=${edit}.firstElementChild
      return text.clientWidth > 0 && text.scrollWidth <= text.clientWidth
    })()`))
    await ev(`${fold}.focus()`)
    for (const expanded of [true, false]) {
      await key("Enter", 13)
      if (!check(`record: fold retains focus when expanded=${expanded}`, await until(
        `${fold} === document.activeElement && ${fold}?.getAttribute("aria-expanded") === "${expanded}"`,
      ))) break
    }
  }

  // The control: an id the catalogue lacks draws the missing state and no specimen.
  await page.navigate(`${base}/gallery.html?specimen=nowhere%2Fnothing`)
  check(
    "an unknown id draws 'No such specimen'",
    await until(`!!document.querySelector('[data-gallery-specimen-missing="nowhere/nothing"]') && !document.querySelector('[data-gallery-specimen]')`),
  )
  writeFileSync(join(out, "report.json"), `${JSON.stringify({ checks, alone, failures }, null, 2)}\n`)
} catch (error) {
  failures.push(String(error?.stack ?? error))
} finally {
  page?.close()
  await stopAndRemove([browser, vite], temp)
}
console.log(`${checks.filter((c) => c.ok).length}/${checks.length} checks passed; ${SPECIMENS.length} specimens; report in ${out}`)
if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`)
  process.exit(1)
}
