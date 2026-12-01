#!/usr/bin/env node
// Cite says what happened to each reference: found, not found, outside what the app may read,
// refused as a credential, held by a machine that did not answer, or a form with no preview.
// Before, the last four were all "not found" (or a found-looking card that said nothing).
//
// Runs the real compiled demo with a disposable HOME and data directory, in headless Chrome at
// 1280 and 390, dark and light. A note holds one reference of each outcome; the check reads each
// chip's state and accessible name, opens each hover card, opens the drawer for the one outside
// the places, and checks that Escape closes the drawer only when focus is in it. Run after
// `make demo`. Optional --out keeps captures and the report.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { paletteCSS } from "../packages/theme/src/palette.ts"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-cite-states-check") : process.argv[arg + 1])
const demo = process.env.DESK_DEMO || join(root, "bin/demo")
const temp = mkdtempSync(join(tmpdir(), "surface-cite-states-"))
const chrome =
  process.env.CHROME ||
  ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(
    existsSync,
  )
assert(chrome, "Chrome is required for the Cite states check")
assert(existsSync(demo), "Build the demo first: make demo")
mkdirSync(out, { recursive: true })

/** The gallery's light audit palette (web/src/gallery/Gallery.tsx, LIGHT_FIXTURE). */
const LIGHT_AUDIT = {
  id: "audit-light",
  name: "Light audit fixture",
  mode: "light",
  background: "#ffffff",
  foreground: "#1f2937",
  accent: "#1756a9",
  red: "#b42318",
  green: "#167443",
  yellow: "#8c6200",
  blue: "#1756a9",
  magenta: "#943d87",
  cyan: "#00727a",
}

// One reference per outcome. Paths are in the disposable HOME; the remote place's host is a
// reserved name that never resolves, so ssh fails at once.
const home = join(temp, "home")
for (const d of ["work", ".ssh", "notes"]) mkdirSync(join(home, d), { recursive: true })
writeFileSync(join(home, "work", "plan.md"), "# Plan\n\nThe plan.\n")
writeFileSync(join(home, ".ssh", "id_rsa"), "not a real key\n")
writeFileSync(join(home, "work", "My Plan ü.md"), "# Ü\n")
const CASES = [
  { label: "found", text: "~/work/plan.md", chip: "found", card: "plan.md" },
  { label: "missing", text: "~/work/nope.md", chip: "not-found", card: "Not found" },
  { label: "outside", text: "/data/example/outside.md", chip: "unsupported", card: "Outside what this app may read" },
  { label: "refused", text: "~/.ssh/id_rsa", chip: "unsupported", card: "Not shown: looks like a credential" },
  { label: "unreachable", text: "remote:box/src/a.go", chip: "error", card: "Could not be reached" },
  {
    label: "unsupported",
    text: "https://gitlab.com/example-org/app/-/merge_requests/7",
    chip: "unsupported",
    card: "No preview for this form",
  },
  // Files on named machines (surface.machines below): this one by its alias, a spaced name in
  // backticks, a known machine with no place, and a machine the settings do not list.
  {
    label: "this-machine",
    text: `lt:${join(home, "work", "plan.md")}`,
    chip: "found",
    card: "plan.md",
    chipText: "laptop:plan.md",
  },
  { label: "spaced", text: "`~/work/My Plan ü.md`", chip: "found", card: "My Plan ü.md" },
  {
    label: "other-machine",
    text: "worker-2:/data/example/report.md",
    chip: "unsupported",
    card: "Outside what this app may read",
    chipText: "worker-2:report.md",
  },
  { label: "unknown-machine", text: "worker-9:/data/example/report.md", chip: "unsupported", card: "No preview for this form" },
]
writeFileSync(
  join(home, "notes", "cite-states.md"),
  `# Cite states\n\n${CASES.map((c) => `- ${c.label}: ${c.text}`).join("\n")}\n`,
)

let app, browser, page
let appLog = ""
const checks = []
const check = (name, value) => {
  assert(value, name)
  checks.push(name)
  console.log(`ok: ${name}`)
}
try {
  const port = await freePort(),
    cdp = await freePort()
  const base = `http://127.0.0.1:${port}`
  app = spawn(demo, [], {
    cwd: root,
    env: {
      ...process.env,
      HOME: home,
      DEMO_ADDR: `127.0.0.1:${port}`,
      DEMO_DATA_DIR: join(temp, "data"),
      XDG_CONFIG_HOME: join(temp, "config"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  for (const stream of [app.stdout, app.stderr])
    stream.on("data", (b) => {
      appLog += b
    })
  await waitFor(`${base}/readyz`)
  const api = async (path, method = "GET", body) => {
    const r = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Origin: base },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    assert(r.ok, `${method} ${path}: ${r.status} ${await r.clone().text()}`)
    return r.status === 204 ? undefined : r.json()
  }
  await api("/api/settings/notes.folder", "PUT", { value: join(home, "notes") })
  await api("/api/settings/surface.machines", "PUT", { value: "laptop=lt, worker-2" })
  await api("/api/settings/surface.this_machine", "PUT", { value: "lt" })
  await api("/api/settings/files.remotes", "PUT", {
    value: JSON.stringify([{ id: "box", label: "box", host: "box.invalid", path: "/srv/box" }]),
  })
  await api("/api/commands/notes.open", "POST", { args: { path: "cite-states.md" } })

  browser = spawn(
    chrome,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
      "--no-first-run",
      `--remote-debugging-port=${cdp}`,
      `--user-data-dir=${join(temp, "chrome")}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  )
  page = await openPage(cdp)
  await page.send("Page.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s, what = s, tries = 150) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(100)
    }
    const seen = await ev(
      `[...document.querySelectorAll('button[data-kind]')].map(c=>c.outerHTML.slice(0,400))`,
    )
    await page.send("Page.captureScreenshot", { format: "png" }).then((r) => writeFileSync(join(out, "failed.png"), Buffer.from(r.data, "base64")))
    throw new Error(`Browser condition timed out: ${what}\nchips: ${JSON.stringify(seen)}`)
  }
  const viewport = async (width) => {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(300)
  }
  const shot = async (name) => {
    const r = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64"))
  }
  const inLight = async (fn) => {
    const vars = paletteCSS(LIGHT_AUDIT)
    const saved = await ev(`(()=>{const r=document.documentElement; const s={style:r.getAttribute('style'), cls:r.className, palette:r.dataset.palette??null}
      for (const [n,v] of Object.entries(${JSON.stringify(vars)})) r.style.setProperty(n,v)
      r.dataset.palette='audit-light'; r.classList.remove('dark'); r.style.colorScheme='light'; return s})()`)
    await sleep(250)
    try {
      await fn()
    } finally {
      await ev(
        `(()=>{const r=document.documentElement; const s=${JSON.stringify(saved)}; r.setAttribute('style', s.style ?? ''); r.className=s.cls; if (s.palette) r.dataset.palette=s.palette; return true})()`,
      )
      await sleep(150)
    }
  }
  const both = async (name) => {
    await shot(`${name}-dark`)
    await inLight(() => shot(`${name}-light`))
  }

  const chips = `[...document.querySelectorAll('button[data-kind]')].filter(c=>c.getBoundingClientRect().width>0)`
  // Each case is a list item that starts with its label ("outside: …"); the chip shows a short name.
  const chipFor = (text) => {
    const c = CASES.find((k) => k.text === text)
    return `${chips}.find(c=>c.closest('li')?.textContent.trim().startsWith(${JSON.stringify(`${c.label}:`)}))`
  }
  const settled = `(()=>{const cs=${chips}; return cs.length>=${CASES.length} && cs.every(c=>!['loading','idle'].includes(c.dataset.state))})()`
  const point = async (expr) => {
    const box = await ev(
      `(()=>{const el=${expr}; if(!el) return null; el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    )
    assert(box, `no element: ${expr}`)
    return box
  }
  const hover = async (expr) => {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
    await sleep(250)
    const box = await point(expr)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box })
  }
  const click = async (expr) => {
    const box = await point(expr)
    for (const type of ["mousePressed", "mouseReleased"])
      await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
  }
  const cardTitle = `(()=>{const c=[...document.querySelectorAll('[data-slot="cite-card"]')].find(c=>c.getBoundingClientRect().width>0); return c?.querySelector('.font-semibold')?.textContent ?? null})()`

  for (const width of [1280, 390]) {
    await viewport(width)
    await page.send("Page.navigate", { url: base })
    await until(`!!document.querySelector('.flexlayout__layout')`, "the desk draws")
    await until(settled, `every chip settles at ${width}`)

    for (const c of CASES) {
      const got = await ev(
        `(()=>{const el=${chipFor(c.text)}; return el ? {state: el.dataset.state, name: el.getAttribute('aria-label'), html: el.outerHTML.slice(0,500)} : null})()`,
      )
      if (got?.state !== c.chip) console.log(JSON.stringify(got))
      check(`${width}: ${c.label} chip is ${c.chip} (${got?.name})`, got?.state === c.chip)
      if (c.chipText) check(`${width}: ${c.label} chip shows its machine`, got?.name?.includes(c.chipText))
      await hover(chipFor(c.text))
      await until(`${cardTitle}===${JSON.stringify(c.card)}`, `${c.label} card title at ${width}`, 60)
      check(`${width}: ${c.label} card says "${c.card}"`, true)
      if (["outside", "unreachable", "this-machine", "other-machine"].includes(c.label))
        await both(`hover-${c.label}-${width}`)
    }
    // Missing is never confused with the rest: only the missing file says "not found".
    const notFound = await ev(`${chips}.filter(c=>c.dataset.state==='not-found').length`)
    check(`${width}: exactly one chip is not found`, notFound === 1)

    // The drawer for a file outside the places says which file and why.
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
    await sleep(300)
    await click(chipFor("/data/example/outside.md"))
    await until(
      `!!document.querySelector('[data-slot="window-cite-drawer"], [data-slot="sheet-content"]')`,
      "the drawer opens",
    )
    await until(
      `(document.querySelector('[data-slot="window-cite-drawer"], [data-slot="sheet-content"]')?.textContent??'').includes('Add a place that holds this path')`,
      "the drawer says why",
    )
    check(`${width}: the drawer says the file is outside the places and how to fix it`, true)
    await both(`drawer-outside-${width}`)

    // Escape closes the drawer only when focus is in it.
    const drawer = `document.querySelector('[data-slot="window-cite-drawer"]')`
    if (await ev(`!!${drawer}`)) {
      await ev(`(document.activeElement?.blur?.(), document.body.focus(), true)`)
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
      await sleep(200)
      check(`${width}: Escape with focus outside the drawer leaves it open`, await ev(`!!${drawer}`))
      await ev(`(${drawer}.focus(), true)`)
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
      await until(`!${drawer}`, "Escape in the drawer closes it", 30)
      check(`${width}: Escape with focus in the drawer closes it`, true)
    }
  }
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2))
  console.log(`cite states: ${checks.length} checks passed; captures in ${out}`)
} catch (err) {
  console.error(appLog.split("\n").slice(-30).join("\n"))
  throw err
} finally {
  page?.close()
  await stopAndRemove([browser, app], temp)
}
