#!/usr/bin/env node
// Floating and docking windows on a tiled desk, in the real compiled demo with a disposable data
// directory. A floated window was drawn twice (tiling and float), flexlayout refused the model and
// the page went blank, and stayed blank after reload. Run after `make demo`; failures stop CI.
// Optional --out keeps captures and the report.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-desk-float-check") : process.argv[arg + 1])
const demo = process.env.DESK_DEMO || join(root, "bin/demo")
const temp = mkdtempSync(join(tmpdir(), "surface-desk-float-"))
const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
assert(chrome, "Chrome is required for the desk float check")
assert(existsSync(demo), "Build the demo first: make demo")
mkdirSync(out, { recursive: true })
let app, browser, page
let appLog = ""
const checks = []
const check = (name, value) => {
  assert(value, name)
  checks.push(name)
}
try {
  const port = await freePort(),
    cdp = await freePort()
  const base = `http://127.0.0.1:${port}`
  app = spawn(demo, [], {
    cwd: root,
    env: { ...process.env, DEMO_ADDR: `127.0.0.1:${port}`, DEMO_DATA_DIR: join(temp, "data"), XDG_CONFIG_HOME: join(temp, "config") },
    stdio: ["ignore", "pipe", "pipe"],
  })
  for (const stream of [app.stdout, app.stderr]) stream.on("data", (b) => { appLog += b })
  await waitFor(`${base}/readyz`)
  const api = async (path, method = "GET", body) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", Origin: base }, body: body === undefined ? undefined : JSON.stringify(body) })
    assert(r.ok, `${method} ${path}: ${r.status} ${await r.clone().text()}`)
    return r.json()
  }
  const act = (a) => api("/api/desk/actions", "POST", a)
  const deskState = () => api("/api/desk")
  const floated = (st) => (st.tree.floats ?? []).flatMap((f) => JSON.stringify(f.root).match(/"wins":\[[^\]]*\]/g) ?? []).join()
  const open = async (view, key) => (await act({ type: "open", view, ...(key ? { key } : {}) })).window

  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(temp, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
  page = await openPage(cdp)
  await page.send("Page.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s, what = s) => {
    for (let i = 0; i < 100; i++) {
      if (await ev(s)) return true
      await sleep(100)
    }
    throw new Error(`Browser condition timed out: ${what}`)
  }
  const viewport = async (width) => {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(200)
  }
  const shot = async (name) => {
    const r = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64"))
  }
  const click = async (s) => {
    const box = await ev(`(()=>{const el=(${s}); if(!el) throw Error('Missing target'); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box })
    // Full-frame window actions reveal on hover before they accept pointer events.
    await until(`(${s}).contains(document.elementFromPoint(${box.x},${box.y}))`, "window action accepts the pointer")
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
    await sleep(300)
  }
  const tabVisible = (title) => `[...document.querySelectorAll('.flexlayout__tab_button_content, .flexlayout__tab_button')].some(t=>t.textContent.trim()===${JSON.stringify(title)} && t.getBoundingClientRect().width>0)`
  // The desk draws: the page is mounted, the window manager is there, and no arrangement error shows.
  const draws = `(()=>{const r=document.getElementById('root'); return !!r && r.children.length>0 && !!document.querySelector('.flexlayout__layout') && !document.body.innerText.includes('could not be arranged')})()`
  const drawsAfterReload = async (label) => {
    await until(draws, `${label}: desk draws`)
    check(`${label}: desk draws`, true)
    await page.send("Page.reload")
    await sleep(500)
    await until(draws, `${label}: desk draws after reload`)
    check(`${label}: desk draws after reload`, true)
  }
  const ids = (st) => {
    const out = []
    const walk = (n) => (n.type === "stack" ? out.push(...(n.wins ?? [])) : (n.children ?? []).forEach(walk))
    walk(st.tree.root)
    for (const f of st.tree.floats ?? []) walk(f.root)
    return out
  }
  const eachOnce = async (label) => {
    const st = await deskState()
    const all = ids(st)
    check(`${label}: every window is in the saved tree exactly once`, all.length === st.wins.length && new Set(all).size === all.length)
  }

  // Two windows, tiled, the focused one full frame: the state from the report.
  await act({ type: "layout", layout: "tile" })
  const first = await open("scratch")
  const second = await open("notes")
  await act({ type: "focus", id: second.id })
  await viewport(1280)
  await page.send("Page.navigate", { url: base })
  await until(draws, "first load draws")
  await until(tabVisible(second.title), "focused window shown")
  await click(`document.querySelector('[aria-label=${JSON.stringify(`Float ${second.title}`)}]')`)
  await until(`!!document.querySelector('[aria-label=${JSON.stringify(`Dock ${second.title}`)}]')`, "floated window offers Dock")
  check("two windows: Float puts the focused window in a float", floated(await deskState()).includes(second.id))
  await shot("floated-two-1280")
  await drawsAfterReload("two windows, focused floated")
  await eachOnce("two windows, focused floated")
  check("two windows: the window behind the float is the other module", await ev(tabVisible(first.title)))
  await click(`document.querySelector('[aria-label=${JSON.stringify(`Dock ${second.title}`)}]')`)
  await until(`!!document.querySelector('[aria-label=${JSON.stringify(`Float ${second.title}`)}]')`, "docked window offers Float")
  check("two windows: Dock returns the window to the tiling", !floated(await deskState()).includes(second.id))
  await drawsAfterReload("two windows, docked")
  await eachOnce("two windows, docked")

  // Seven windows: the focused one, one in the background, and a second window of a module.
  const more = []
  for (const view of ["files", "inbox", "reader", "drafts"]) more.push(await open(view))
  const twin = await open("notes", "second-notes")
  const seven = await deskState()
  check("seven windows open", seven.wins.length === 7)
  await act({ type: "focus", id: more[3].id })
  await page.send("Page.reload")
  await until(draws, "seven windows draw")
  await click(`document.querySelector('[aria-label=${JSON.stringify(`Float ${more[3].title}`)}]')`)
  await drawsAfterReload("seven windows, focused floated")
  await eachOnce("seven windows, focused floated")
  await shot("floated-seven-1280")
  // A background window, floated the way an agent's desk tool does it.
  await act({ type: "float", id: more[0].id })
  await drawsAfterReload("seven windows, background floated by action")
  await eachOnce("seven windows, background floated by action")
  // A second window of the same module, then its first.
  await act({ type: "focus", id: twin.id })
  await act({ type: "float", id: twin.id })
  await drawsAfterReload("seven windows, second notes window floated")
  await act({ type: "float", id: second.id })
  await drawsAfterReload("seven windows, both notes windows floated")
  await eachOnce("seven windows, both notes windows floated")
  // Everything back into the tiling.
  for (const w of [more[3], more[0], twin, second]) await act({ type: "float", id: w.id })
  check("seven windows: all docked again", floated(await deskState()) === "")
  await drawsAfterReload("seven windows, all docked")
  await eachOnce("seven windows, all docked")

  // Narrow: one window at a time; a floated focused window still draws.
  await viewport(390)
  await act({ type: "focus", id: more[1].id })
  await act({ type: "float", id: more[1].id })
  await drawsAfterReload("390, focused floated by action")
  await shot("floated-390")
  await act({ type: "float", id: more[1].id })
  await drawsAfterReload("390, docked")

  writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2))
  console.log(`desk float: ${checks.length} checks pass`)
} catch (err) {
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks, error: String(err?.stack ?? err), appLog: appLog.slice(-4000) }, null, 2))
  try {
    if (page) {
      const r = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, "failure.png"), Buffer.from(r.data, "base64"))
    }
  } catch {}
  throw err
} finally {
  page?.close()
  await stopAndRemove([browser, app], temp)
}
