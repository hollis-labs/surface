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
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { paletteCSS } from "../../packages/theme/src/palette.ts"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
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

/**
 * An artifacts service in memory: the resolve API (contract v1) for one artifact and one stored
 * file, and the live previews list. CITE_LIVE_ARTIFACTS=<public URL> uses a running service
 * instead, with its newest artifact and preview (a manual check; CI uses this fake).
 */
function fakeArtifacts() {
  let base = ""
  const report = {
    kind: "file",
    title: "Weekly report",
    name: "index.md",
    type: "text/markdown; charset=utf-8",
    size: 24,
    modified: "2026-11-30T12:00:00Z",
    preview: { kind: "text", lines: ["# Weekly", "", "All good."], start: 1, end: 3, total_lines: 3 },
  }
  const published = []
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x")
    const json = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" })
      res.end(JSON.stringify(body))
    }
    if (u.pathname === "/api/previews") {
      const until = new Date(Date.now() + 3600_000).toISOString()
      return json(200, {
        previews: [{ name: "myapp", host: "devbox", port: 5173, seat: "designer", expires: until, url: "https://myapp.previews.example/", expired: false }],
      })
    }
    if (u.pathname === "/api/publish" && req.method === "POST") {
      const chunks = []
      for await (const c of req) chunks.push(c)
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { error: "no token" })
      const id = `seat/desk/2026-11-30-${u.searchParams.get("slug")}`
      published.push({ query: Object.fromEntries(u.searchParams), body: Buffer.concat(chunks).toString() })
      return json(201, { id, version: 1, title: u.searchParams.get("title"), url: `${base}/a/${id}/v1/${u.searchParams.get("filename")}` })
    }
    if (u.pathname !== "/api/resolve") return json(404, { error: "not found" })
    const ref = u.searchParams.get("ref") ?? ""
    const id = "seat/designer/2026-11-30-report"
    if (ref === `artifact:${id}` || ref.startsWith(`${base}/a/${id}/`))
      return json(200, {
        ...report,
        ref,
        path: `/data/shared/artifacts/${id}/v1/index.md`,
        url: `${base}/a/${id}/v1/index.md`,
        raw_url: `${base}/a/${id}/v1/index.md?raw=1`,
        artifact: { id, title: "Weekly report", version: 1, latest_version: 2, seat: "designer", file: "index.md", url: `${base}/a/${id}/v1/` },
      })
    if (ref.startsWith(`${base}/a/seat/desk/`))
      return json(200, { ...report, ref, title: "plan.md", name: "plan.md", path: "/data/shared/artifacts/seat/desk/plan.md", url: ref })
    if (ref === "/data/shared/work/report.md")
      return json(200, { ...report, ref, title: "report.md", name: "report.md", path: ref, url: `${base}/fs/work/report.md` })
    if (ref.startsWith("artifact:") || ref.startsWith("/data/shared/")) return json(404, { error: "no such thing" })
    return json(403, { error: "not served" })
  })
  return {
    server,
    published,
    listen: () =>
      new Promise((ok) =>
        server.listen(0, "127.0.0.1", () => {
          base = `http://127.0.0.1:${server.address().port}`
          ok(base)
        }),
      ),
  }
}

/** The seat token the fake service takes, and the file the app reads it from. */
const TOKEN = `art1_desk_${"A".repeat(43)}`

const live = process.env.CITE_LIVE_ARTIFACTS?.replace(/\/+$/, "")
const fake = live ? null : fakeArtifacts()
const artifactsURL = live ?? (await fake.listen())
/** The artifact cases: the fake's, or the live service's newest artifact and preview. */
async function artifactCases() {
  if (!live)
    return [
      { label: "artifact-url", text: `${artifactsURL}/a/seat/designer/2026-11-30-report/v1/index.md`, chip: "found", card: "Weekly report" },
      { label: "artifact-id", text: "artifact:seat/designer/2026-11-30-gone", chip: "not-found", card: "Not found" },
      { label: "stored", text: "store:/data/shared/work/report.md", chip: "found", card: "report.md", chipText: "store:report.md" },
      { label: "preview", text: "https://myapp.previews.example/", chip: "found", card: "myapp.previews.example" },
      // A page on a preview is that page, not the preview's root.
      { label: "preview-page", text: "https://myapp.previews.example/folio/?a=1#b", chip: "found", card: "myapp.previews.example/folio/" },
    ]
  const { artifacts } = await (await fetch(`${live}/api/artifacts?limit=1`)).json()
  assert(artifacts?.length, "the live service lists an artifact")
  const a = artifacts[0]
  const resolved = await (await fetch(`${live}/api/resolve?ref=${encodeURIComponent(`artifact:${a.id}`)}`)).json()
  return [
    { label: "artifact-url", text: a.url, chip: "found", card: a.title },
    { label: "artifact-id", text: `artifact:${a.id}`, chip: "found", card: a.title },
    { label: "stored", text: `store:${resolved.path}`, chip: "found", card: resolved.title },
  ]
}

// One reference per outcome. Paths are in the disposable HOME; the remote place's host is a
// reserved name that never resolves, so ssh fails at once.
const home = join(temp, "home")
for (const d of ["work", ".ssh", "notes"]) mkdirSync(join(home, d), { recursive: true })
writeFileSync(join(home, "work", "plan.md"), "# Plan\n\nThe plan.\n")
writeFileSync(join(home, ".ssh", "id_rsa"), "not a real key\n")
writeFileSync(join(home, "work", "My Plan ü.md"), "# Ü\n")
writeFileSync(join(home, "work", "long.md"), Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n"))
// A 2x2 PNG, so the thumbnail has something to draw.
writeFileSync(
  join(home, "work", "shot.png"),
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8DwnwEJMDGgAcICAP8hAv6yW8DFAAAAAElFTkSuQmCC",
    "base64",
  ),
)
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
  // Previews: the cited lines marked in the card, and an image's thumbnail.
  { label: "range", text: "~/work/long.md:20-24", chip: "found", card: "long.md", chipText: "long.md:20-24", visual: "line 20", marked: 20 },
  { label: "image", text: "~/work/shot.png", chip: "found", card: "shot.png", visual: "img" },
  // A web page: its card on hover and focus, and a click opens it where it lives.
  { label: "web", text: "https://example.com/docs/guide", chip: "unsupported", card: "example.com" },
  { label: "web-html", text: "https://example.com/docs/page.html#part-2", chip: "unsupported", card: "example.com" },
  // Files on named machines (the config file below): this one by its alias, a spaced name in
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
  // The artifacts service: its links and ids, a path on its storage machine, a live preview.
  ...(await artifactCases()),
]
writeFileSync(
  join(home, "notes", "cite-states.md"),
  `# Cite states\n\n${CASES.map((c) => `- ${c.label}: ${c.text}`).join("\n")}\n- shortcut: app#41\n`,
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
  // The Cite config file (shared across apps) and this app's machine.
  const citeConfig = (extra = "") =>
    writeFileSync(
      join(temp, "cite.yaml"),
      `machines:\n  laptop: [lt]\n  worker-2: []\n  store: []\nartifacts_url: ${artifactsURL}\nstorage_machine: store\npreview_domain: previews.example\n${extra}`,
    )
  citeConfig()
  await api("/api/settings/surface.cite_config_file", "PUT", { value: join(temp, "cite.yaml") })
  await api("/api/settings/surface.this_machine", "PUT", { value: "lt" })
  if (!live) {
    writeFileSync(join(temp, "artifacts.token"), `${TOKEN}\n`, { mode: 0o600 })
    await api("/api/settings/surface.artifacts_token_file", "PUT", { value: join(temp, "artifacts.token") })
  }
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
      const result = await ev(s)
      if (result) return result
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
  const visibleCard = `[...document.querySelectorAll('[data-slot="cite-card"]')].find(c=>c.getBoundingClientRect().width>0)`
  const cardTitle = `(()=>{const c=[...document.querySelectorAll('[data-slot="cite-card"]')].find(c=>c.getBoundingClientRect().width>0); return c?.querySelector('.font-semibold')?.textContent ?? null})()`

  for (const width of [1280, 390]) {
    await viewport(width)
    await page.send("Page.navigate", { url: base })
    await until(`!!document.querySelector('.flexlayout__layout')`, "the desk draws")
    await until(settled, `every chip settles at ${width}`)

    for (const c of CASES) {
      // A desk refresh can restart a lookup after the initial batch settled. Take
      // the snapshot in the same evaluation that sees a terminal state.
      const got = await until(
        `(()=>{
          const el=${chipFor(c.text)}
          if (!el || ['idle','loading'].includes(el.dataset.state)) return null
          return {state: el.dataset.state, name: el.getAttribute('aria-label'), html: el.outerHTML.slice(0,500)}
        })()`,
        `${c.label} chip settles at ${width}`,
      )
      if (got?.state !== c.chip) console.log(JSON.stringify(got))
      check(`${width}: ${c.label} chip is ${c.chip} (${got?.name})`, got?.state === c.chip)
      if (c.chipText) check(`${width}: ${c.label} chip says ${c.chipText}`, got?.name?.includes(c.chipText))
      await hover(chipFor(c.text))
      await until(`${cardTitle}===${JSON.stringify(c.card)}`, `${c.label} card title at ${width}`, 60)
      check(`${width}: ${c.label} card says "${c.card}"`, true)
      if (c.visual) {
        const vis = `[...document.querySelectorAll('[data-slot="cite-card"] [data-slot="cite-visual"]')].find(v=>v.getBoundingClientRect().width>0)`
        if (c.visual === "img") await until(`(()=>{const i=${vis}?.querySelector('img'); return !!i && i.complete && i.naturalWidth>0})()`, `${c.label} thumbnail loads at ${width}`, 60)
        else await until(`(${vis}?.textContent??'').includes(${JSON.stringify(c.visual)})`, `${c.label} preview at ${width}`, 60)
        // A cited range is the source with those lines marked.
        if (c.marked) await until(`!!${vis}?.querySelector('[data-line="${c.marked}"][data-marked]')`, `${c.label} marks line ${c.marked} at ${width}`, 30)
        check(`${width}: ${c.label} card shows its preview`, true)
      }
      if (["outside", "unreachable", "this-machine", "other-machine", "artifact-url", "stored", "preview", "preview-page", "range", "image"].includes(c.label))
        await both(`hover-${c.label}-${width}`)
    }
    // The card of a page on a live preview opens that page: path, query and fragment.
    const pageCase = CASES.find((c) => c.label === "preview-page")
    if (pageCase) {
      // Where the link goes: the app's Browser (browser.open) when it has one, else a new tab.
      // Both are caught here, and nothing is opened.
      await ev(`(()=>{window.__opened=[]; window.open=(u)=>{window.__opened.push(String(u)); return null}
        if (!window.__fetch) window.__fetch=window.fetch
        window.fetch=(input, init)=>{const u=String(input?.url ?? input)
          if (u.includes('/api/commands/browser.open')) {window.__opened.push(JSON.parse(init?.body ?? '{}').args?.url ?? null)
            return Promise.resolve(new Response('{"result":null}', {headers:{'Content-Type':'application/json'}}))}
          return window.__fetch(input, init)}
        return true})()`)
      await hover(chipFor(pageCase.text))
      await until(
        `(()=>{const c=${visibleCard}; if (c?.querySelector('.font-semibold')?.textContent!==${JSON.stringify(pageCase.card)}) return false
          const b=c.querySelector('[data-slot="cite-open"]'); if (!b) return false; b.click(); return true})()`,
        `preview-page card opens its address at ${width}`,
        60,
      )
      await until(`window.__opened.length>0`, `preview-page link opens at ${width}`, 30)
      const opened = await ev(`(window.fetch=window.__fetch, window.__opened[0] ?? null)`)
      check(`${width}: a preview page's card opens the page cited (${opened})`, opened === pageCase.text)
    }

    // Missing is never confused with the rest: only the missing file says "not found".
    const notFound = await ev(`${chips}.filter(c=>c.dataset.state==='not-found').length`)
    const wantNotFound = CASES.filter((c) => c.chip === "not-found").length
    check(`${width}: only the missing are not found (${wantNotFound})`, notFound === wantNotFound)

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

    // The drawer for cited lines shows them numbered and marked, before the file.
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
    await sleep(300)
    // Focus came back to the last chip and its card is open; the click is the chip's own.
    await ev(`(document.activeElement?.blur?.(), ${chipFor("~/work/long.md:20-24")}.click(), true)`)
    const drawerText = `(document.querySelector('[data-slot="window-cite-drawer"], [data-slot="sheet-content"]')?.textContent??'')`
    const drawerEl = `document.querySelector('[data-slot="window-cite-drawer"], [data-slot="sheet-content"]')`
    await until(
      `${drawerText}.includes('line 20 to 24') && !!${drawerEl}?.querySelector('[data-slot="code-lines"] [data-line="20"][data-marked]') && !${drawerEl}?.querySelector('[data-line="19"][data-marked]')`,
      "the drawer shows the cited lines",
    )
    check(`${width}: the drawer shows the cited lines, marked`, true)
    await both(`drawer-range-${width}`)
    await ev(`(document.querySelector('[aria-label="Close reference drawer"]')?.click(), true)`)
    await until(`!document.querySelector('[data-slot="window-cite-drawer"]')`, "the drawer closes", 30)
    await keyboardChecks(width)
    if (!live) await actionsChecks(width)
  }
  // The config file is read again when it changes: a repository added to it makes its bare
  // name#N a reference on the page as it is, with no restart and no reload.
  const shortcutChip = `[...document.querySelectorAll('li')].find(l=>l.textContent.trim().startsWith('shortcut:'))?.querySelector('button[data-kind="forge.pr"]')`
  check("before: app#41 is text, no repository is configured", !(await ev(`!!${shortcutChip}`)))
  citeConfig("repo_shortcuts: [example-org/app]\n")
  await until(`!!${shortcutChip}`, "an edit of the config file makes app#41 a pull request reference", 150)
  check("after an edit of the config file, app#41 is a pull request reference without a reload", true)

  writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2))

  /**
   * The actions menu says what each action does to what: Download is the original bytes and only
   * for a file; Export is what is shown; Copy reference is the reference; Publish to artifacts
   * says exactly what is sent where before it sends it, then gives the artifact's reference.
   */
  // Every chip, card action and the drawer (a bottom sheet when narrow) by keyboard alone; a web
  // address opens directly.
  async function keyboardChecks(width) {
    const key = async (k, code = k, vk = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40 }[k], extra = {}) => {
      // Enter activates a button only with its text, as a real key press sends it.
      const text = k === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, ...text, ...extra })
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, ...extra })
    }
    const active = `document.activeElement`
    const found = chipFor(CASES.find((c) => c.label === "found").text)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
    await sleep(300)
    // Arrive by keyboard: focus the chip after it, then Shift+Tab.
    await ev(`(()=>{const cs=${chips}; const i=cs.indexOf(${found}); cs[i+1].focus(); return true})()`)
    await key("Tab", "Tab", 9, { modifiers: 8 })
    await until(`${active}===${found}`, `Tab reaches the chip at ${width}`, 30)
    await until(`${cardTitle}==="plan.md"`, `focus opens the card at ${width}`, 60)
    check(`${width}: Tab reaches a chip and focus opens its card`, true)
    await key("ArrowDown")
    await until(`${active}?.dataset?.slot==="cite-view" && !!${active}.closest('[data-slot="cite-card"]')`, `ArrowDown enters the card at ${width}`, 30)
    const order = []
    for (let i = 0; i < 3; i++) {
      order.push(await ev(`${active}?.dataset?.slot ?? ${active}?.getAttribute('aria-label') ?? ${active}?.textContent?.trim()`))
      await key("Tab")
    }
    check(`${width}: the card's actions by keyboard: ${order.join(" → ")}`, order[0] === "cite-view" && order[1] === "cite-open" && order[2] === "cite-copy")
    await key("Escape")
    await until(`${active}===${found}`, `Escape returns to the chip at ${width}`, 30)
    check(`${width}: Escape in the card returns focus to its chip`, true)
    // View from the card, then Escape: focus comes back to the chip, not to the page.
    await key("ArrowDown")
    await until(`${active}?.dataset?.slot==="cite-view"`, `ArrowDown enters the card again at ${width}`, 30)
    await key("Enter")
    const panelSel = `document.querySelector('[data-slot="window-cite-drawer"], [data-slot="sheet-content"]')`
    await until(`!!${panelSel}`, `View opens the record at ${width}`, 30)
    let inPanel = await ev(`${panelSel}.contains(${active})`)
    for (let i = 0; i < 40 && !inPanel; i++) {
      await key("Tab")
      inPanel = await ev(`${panelSel}.contains(${active})`)
    }
    await key("Escape")
    await until(`!${panelSel}`, `Escape closes the record opened with View at ${width}`, 30)
    await until(`${active}===${found}`, `focus returns to the chip after View and Escape at ${width}`, 30)
    check(`${width}: View, then Escape from the record, returns focus to the chip`, true)
    await key("Enter")
    const panel = `document.querySelector('[data-slot="window-cite-drawer"], [data-slot="sheet-content"]')`
    await until(`!!${panel}`, `Enter opens the record at ${width}`, 30)
    await until(`!!${panel}.querySelector('[data-slot="cite-drawer-open"]') && !!${panel}.querySelector('[data-slot="cite-copy"]')`, `the record's actions at ${width}`, 60)
    const side = await ev(`${panel}.dataset.side ?? ${panel}.getAttribute('data-side')`)
    if (width < 480) check(`${width}: the record is a bottom sheet (${side})`, side === "bottom")
    // The record's actions are reachable: focus moves into it, or Tab from the chip reaches it.
    let inside = await ev(`${panel}.contains(${active})`)
    for (let i = 0; i < 40 && !inside; i++) {
      await key("Tab")
      inside = await ev(`${panel}.contains(${active})`)
    }
    check(`${width}: the record (drawer or sheet) is reachable by keyboard`, inside)
    await both(`keyboard-record-${width}`)
    await key("Escape")
    await until(`!${panel}`, `Escape closes the record at ${width}`, 30)
    await until(`${active}===${found}`, `focus returns to the chip at ${width}`, 30)
    check(`${width}: Escape from the record returns focus to the chip`, true)
    // Moving on at once: View, Escape, Tab to the next chip and ArrowDown into its card, all within the
    // late focus return's window. Focus stays in the new card; it never jumps back to the old chip.
    await key("ArrowDown")
    await until(`${active}?.dataset?.slot==="cite-view"`, `ArrowDown enters the card for View at ${width}`, 30)
    await key("Enter")
    await until(`!!${panel}`, `View opens the record again at ${width}`, 30)
    await ev(`(${panel}.querySelector('button, a, [tabindex]')?.focus(), true)`)
    await key("Escape")
    await until(`!${panel} && ${active}===${found}`, `Escape closes it and focus is on the chip at ${width}`, 60)
    await key("Tab")
    const nextChip = await ev(`${active}?.dataset?.slot==="hover-card-trigger" && ${active}!==${found}`)
    await key("ArrowDown")
    const trail = []
    for (const at of [36, 186, 436]) {
      await sleep(at - (trail.length ? [36, 186, 436][trail.length - 1] : 0))
      trail.push(
        await ev(`(()=>{const a=${active}; return {at:${at}, oldChip:a===${found}, inCard:!!a?.closest?.('[data-slot="cite-card"]'), what:a?.dataset?.slot ?? a?.tagName}})()`),
      )
    }
    console.log(`  focus trail at ${width}: ${JSON.stringify({ nextChip, trail })}`)
    check(
      `${width}: View, Escape, Tab, ArrowDown at once: focus stays in the next card, never back on the old chip`,
      nextChip && trail.every((t) => !t.oldChip) && trail.at(-1).inCard,
    )
    await key("Escape")
    await sleep(200)
    // A web address opens where it lives: no drawer, the page is opened.
    await ev(`(()=>{window.__opened=[]; window.open=(u)=>{window.__opened.push(String(u)); return null}
      if (!window.__fetch) window.__fetch=window.fetch
      window.fetch=(input, init)=>{const u=String(input?.url ?? input)
        if (u.includes('/api/commands/browser.open')) {window.__opened.push(JSON.parse(init?.body ?? '{}').args?.url ?? null)
          return Promise.resolve(new Response('{"result":null}', {headers:{'Content-Type':'application/json'}}))}
        return window.__fetch(input, init)}
      return true})()`)
    const web = chipFor(CASES.find((c) => c.label === "web").text)
    await ev(`(${web}.focus(), true)`)
    await key("Enter")
    await until(`window.__opened.length>0`, `the web chip opens its page at ${width}`, 30)
    const opened = await ev(`(window.fetch=window.__fetch, window.__opened[0])`)
    await sleep(200)
    check(`${width}: a web address chip opens it directly (${opened}), not the record`, opened === "https://example.com/docs/guide" && !(await ev(`!!${panel}`)))
    // A web page ending .html opens directly too, with its fragment.
    await ev(`(window.__opened=[], window.fetch=(input, init)=>{const u=String(input?.url ?? input)
      if (u.includes('/api/commands/browser.open')) {window.__opened.push(JSON.parse(init?.body ?? '{}').args?.url ?? null)
        return Promise.resolve(new Response('{"result":null}', {headers:{'Content-Type':'application/json'}}))}
      return window.__fetch(input, init)}, true)`)
    const webHtml = chipFor(CASES.find((c) => c.label === "web-html").text)
    await ev(`(${webHtml}.focus(), true)`)
    await key("Enter")
    await until(`window.__opened.length>0`, `the .html web chip opens its page at ${width}`, 30)
    const openedHtml = await ev(`(window.fetch=window.__fetch, window.__opened[0])`)
    await sleep(200)
    check(
      `${width}: a .html web chip opens it directly with its fragment (${openedHtml}), not the record`,
      openedHtml === "https://example.com/docs/page.html#part-2" && !(await ev(`!!${panel}`)),
    )
  }

  async function actionsChecks(width) {
    const menuItems = `[...document.querySelectorAll('[role="menuitem"]')].map(i=>i.textContent.trim())`
    const openMenu = async (label) => {
      await ev(`(document.activeElement?.blur?.(), true)`)
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
      await sleep(200)
      await hover(chipFor(CASES.find((c) => c.label === label).text))
      await until(`!!${visibleCard}`, `${label} card`, 60)
      await ev(`(${visibleCard}.querySelector('button[aria-label^="Actions for"]').click(), true)`)
      await until(`${menuItems}.length>3`, `${label} menu opens`, 60)
      return ev(menuItems)
    }
    const has = (items, name) => items.some((t) => t.startsWith(name))
    let items = await openMenu("found")
    check(
      `${width}: a file's menu has Copy reference, Copy text, Download, Export, Publish`,
      ["Copy reference", "Copy text", "Download", "Export as Markdown", "Publish to artifacts"].every((n) => has(items, n)) &&
        !has(items, "Copy id"),
    )
    await both(`menu-file-${width}`)
    items = await openMenu("preview")
    check(`${width}: a live preview has no Download and no Publish`, !has(items, "Download") && !has(items, "Publish"))
    items = await openMenu("artifact-url")
    check(`${width}: a stored artifact downloads its bytes and is not published again`, has(items, "Download") && !has(items, "Publish"))

    items = await openMenu("found")
    const before = fake.published.length
    await ev(`([...document.querySelectorAll('[role="menuitem"]')].find(i=>i.textContent.trim().startsWith('Publish to artifacts')).click(), true)`)
    const plan = `(document.querySelector('[data-slot="publish-plan"]')?.textContent??'')`
    await until(`${plan}.includes(${JSON.stringify(`laptop:${join(realpathSync(home), "work", "plan.md")}`)}) && ${plan}.includes('desk')`, "the publish plan says what and where")
    check(`${width}: Publish says the exact source and target before sending`, fake.published.length === before)
    await both(`publish-plan-${width}`)
    await ev(`([...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent.trim()==='Publish').click(), true)`)
    await until(`!!document.querySelector('[data-slot="publish-result"] button[data-kind="artifact"]')`, "the published file is a reference")
    const sent = fake.published.at(-1)
    check(
      `${width}: the file was sent once, with where it came from`,
      sent.body === "# Plan\n\nThe plan.\n" && sent.query.source_host === "laptop" && sent.query.filename === "plan.md",
    )
    await both(`publish-done-${width}`)
    await ev(`([...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent.trim()==='Close').click(), true)`)
    await sleep(300)
  }
  console.log(`cite states: ${checks.length} checks passed; captures in ${out}`)
} catch (err) {
  console.error(appLog.split("\n").slice(-30).join("\n"))
  throw err
} finally {
  page?.close()
  fake?.server.close()
  await stopAndRemove([browser, app], temp)
}
