#!/usr/bin/env node
// Owned workbench routes stay bound to their modules in native views, compatibility views,
// and the optional workflow developer composition. Run after make demo on disposable data.
// Optional --out keeps captures and the report.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-align-endpoints-check") : process.argv[arg + 1])
const demo = process.env.DESK_DEMO || join(root, "bin/demo")
const temp = mkdtempSync(join(tmpdir(), "surface-align-endpoints-"))
const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
assert(chrome, "Chrome is required for the align endpoints check")
assert(existsSync(demo), "Build the demo first: make demo")
mkdirSync(out, { recursive: true })
let app, browser, page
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
    stdio: "ignore",
  })
  await waitFor(`${base}/readyz`)
  const act = async (a) => {
    const r = await fetch(`${base}/api/desk/actions`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(a) })
    assert(r.ok, `desk action ${a.type}: ${r.status}`)
    return r.json()
  }
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(temp, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
  const requests = new Map()
  page = await openPage(cdp, {
    onEvent: (method, p) => {
      if (method === "Network.requestWillBeSent") requests.set(p.requestId, { url: p.request.url })
      if (method === "Network.responseReceived") {
        const r = requests.get(p.requestId)
        if (r) r.status = p.response.status
      }
    },
  })
  await page.send("Page.enable")
  await page.send("Network.enable")
  const ev = (s) => page.evaluate(s)
  const shot = async (name) => {
    const r = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64"))
  }
  const ownedCalls = (owner) => [...requests.values()].filter((r) =>
    (owner === "align" ? /\/api\/m\/[^/]+\/(proposals|droppads)\b/ : /\/api\/m\/[^/]+\/(lists|items)\b/).test(r.url))
  for (const width of [1280, 390]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false })
    for (const [view, label, owner] of [
      ["surface.workflows", "Workflow samples (its Align tab)", "align"],
      ["align", "Align module window", "align"],
      ["surface.align", "Saved Align compatibility view", "align"],
      ["surface.droppad", "Saved DropPad compatibility view", "align"],
      ["trackers", "Trackers module window", "trackers"],
      ["surface.trackers", "Saved Trackers compatibility view", "trackers"],
    ]) {
      requests.clear()
      const w = (await act({ type: "open", view })).window
      await act({ type: "focus", id: w.id })
      await page.send("Page.navigate", { url: base })
      for (let i = 0; i < 60 && !ownedCalls(owner).some((r) => r.status); i++) await sleep(100)
      await sleep(500)
      const calls = ownedCalls(owner)
      check(`${width} ${label}: asks its owning module`, calls.length > 0 && calls.every((r) => new URL(r.url).pathname.startsWith(`/api/m/${owner}/`)))
      check(`${width} ${label}: every owned request answered 200`, calls.every((r) => r.status === 200))
      check(`${width} ${label}: no "404 Not Found" on the page`, !(await ev(`document.body.innerText.includes("404 Not Found")`)))
      const expectedRoute = owner === "align" ? "/proposals" : "/lists"
      check(`${width} ${label}: workbench data loaded`, calls.some((r) => new URL(r.url).pathname.endsWith(expectedRoute)))
      await shot(`${view.replace(/\W+/g, "-")}-${width}`)
      await act({ type: "close", id: w.id })
    }
  }
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2))
  console.log(`align endpoints: ${checks.length} checks pass`)
} catch (err) {
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks, error: String(err?.stack ?? err) }, null, 2))
  throw err
} finally {
  page?.close()
  await stopAndRemove([browser, app], temp)
}
