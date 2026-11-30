#!/usr/bin/env node
// Real compiled demo + disposable library. No model calls or live app data.
// Run after `make demo`; failures stop CI. Optional --out keeps captures/report.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-workbench-check") : process.argv[arg + 1])
const demo = process.env.WORKBENCH_DEMO || join(root, "bin/demo")
const temp = mkdtempSync(join(tmpdir(), "surface-workbench-"))
const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
assert(chrome, "Chrome is required for the compiled Workbench regression")
assert(existsSync(demo), "Build the demo first: make demo")
mkdirSync(out, { recursive: true })
let app, browser, page
let appLog = ""
const checks = []
const check = (name, value) => { assert(value, name); checks.push(name) }
try {
  const port = await freePort(), cdp = await freePort()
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
  await api("/api/settings/chat.url", "PUT", { value: "http://127.0.0.1:1" })
  await api("/api/settings/chat.key_file", "PUT", { value: "" })
  const agent = await api("/api/m/workbench/agents", "POST", { name: "responsive-check", template: "embedded" })
  const saved = await api(`/api/m/workbench/agents/${agent.id}`)
  const run = await api(`/api/m/workbench/agents/${agent.id}/suites/basics/run`, "POST", { mode: "offline" })
  for (let i = 0; i < 100; i++) {
    const result = await api(`/api/m/workbench/agents/${agent.id}/runs/${run.id}`)
    if (result.status === "done") { check("offline evaluation completes", result.failed === 0); break }
    assert(i < 99, "offline evaluation timed out")
    await sleep(100)
  }
  const opened = await api("/api/commands/workbench.open", "POST", {})
  const win = opened.result.id
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(temp, "chrome")}`, "about:blank"], { stdio: "ignore" })
  page = await openPage(cdp)
  await page.send("Page.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s) => {
    for (let i = 0; i < 100; i++) { if (await ev(s)) return; await sleep(100) }
    throw new Error(`Browser condition timed out: ${s}`)
  }
  const click = async (s) => {
    const box = await ev(`(()=>{const el=(${s}); if(!el) throw Error('Missing target'); el.scrollIntoView({block:'nearest',inline:'nearest'}); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
    await sleep(150)
  }
  const viewport = async (width) => { await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200) }
  const shot = async (name) => { const r = await page.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64")) }
  const lib = `(document.querySelector('aside[aria-label="Agent library"]') || document.querySelector('aside'))`
  const editor = `(document.querySelector('main[aria-label="Agent editor"]') || document.querySelector('main'))`
  const tabs = `[...document.querySelectorAll('[aria-label="Agent sections"] [role=tab]')]`
  const button = (text) => `[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)} && x.getBoundingClientRect().width>0)`
  await viewport(390)
  await page.send("Page.navigate", { url: base })
  await until(`!!document.querySelector('[href="#agent-${agent.id}"]')`)
  check("unselected narrow window shows full library", await ev(`${lib}.getBoundingClientRect().width>340 && ${editor}.getBoundingClientRect().width===0`))
  await shot("library-390")
  await click(`document.querySelector('[data-agent-id="${agent.id}"]')`)
  await until(`!!document.querySelector('[data-agent-heading]') && !!${editor}.querySelector('textarea')`)
  check("selected narrow editor has full width", await ev(`${editor}.getBoundingClientRect().width>340 && ${lib}.getBoundingClientRect().width===0`))
  await ev(`window.draftNode=${editor}.querySelector('textarea'); window.draftText=window.draftNode.value+'\\nDraft survives navigation.'; window.draftNode.focus(); window.draftNode.select()`)
  await page.send("Input.insertText", { text: await ev("window.draftText") })
  await click(button("Agents"))
  check("library navigation restores selected-row focus", await ev(`document.activeElement.getAttribute('data-agent-id')===${JSON.stringify(agent.id)}`))
  await click(button("Back to editor"))
  check("editor navigation restores heading focus", await ev("document.activeElement.hasAttribute('data-agent-heading')"))
  for (const width of [1280, 390, 1280, 390]) {
    await viewport(width)
    check(`draft and editor instance survive resize to ${width}`, await ev(`${editor}.querySelector('textarea')===window.draftNode && window.draftNode.value===window.draftText`))
    check(`library layout at ${width}`, await ev(`${lib}.getBoundingClientRect().width ${width === 390 ? "===" : ">"} 0`))
  }
  await sleep(700)
  const unchanged = await api(`/api/m/workbench/agents/${agent.id}`)
  check("navigation and resizing do not save", unchanged.agent.version === saved.agent.version && unchanged.files["agent.md"] === saved.files["agent.md"])
  await ev(`${tabs}[0].focus()`)
  for (let i = 0; i < 9; i++) {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 })
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 })
  }
  await sleep(200)
  check("keyboard reaches and reveals the last tab", await ev(`(()=>{const el=document.activeElement; const r=el.getBoundingClientRect(); return el.textContent.trim()==='Assembled prompt' && r.left>=0 && r.right<=innerWidth})()`))
  const labels = await ev(`${tabs}.map(x=>x.textContent.trim())`)
  assert.equal(labels.length, 10)
  for (const label of labels) {
    await click(`${tabs}.find(x=>x.textContent.trim()===${JSON.stringify(label)})`)
    await sleep(250)
    check(`${label}: narrow pane has no horizontal overflow`, await ev(`document.documentElement.scrollWidth<=innerWidth && ${editor}.scrollWidth<=${editor}.clientWidth+1`))
    check(`${label}: tabs remain a single row above content`, await ev(`(()=>{const rows=${tabs}.map(x=>x.getBoundingClientRect());const list=document.querySelector('[aria-label="Agent sections"]').getBoundingClientRect();return rows.every(x=>Math.abs(x.top-rows[0].top)<2)&&list.height<50})()`))
    await ev(`${editor}.querySelectorAll('*').forEach(el=>{if(el.scrollHeight>el.clientHeight && getComputedStyle(el).overflowY==='auto')el.scrollTop=0})`)
    await shot(`tab-${label.toLowerCase().replace(/\W+/g, "-")}-390`)
  }
  await click(`${tabs}.find(x=>x.textContent.trim()==='Prompt')`)
  await viewport(1280)
  await shot("editor-1280")
  await api("/api/desk/actions", "POST", { type: "float", id: win })
  await api("/api/desk/actions", "POST", { type: "rect", id: win, rect: { x: 100, y: 80, w: 440, h: 720 } })
  await sleep(400)
  check("440px floating window uses narrow layout at 1280 viewport", await ev(`${lib}.getBoundingClientRect().width===0 && ${editor}.getBoundingClientRect().width>390 && ${editor}.getBoundingClientRect().width<450`))
  check("draft survives floating-window transition", await ev(`${editor}.querySelector('textarea').value===window.draftText`))
  await shot("editor-floating-440")
  writeFileSync(join(out, "report.json"), JSON.stringify({ version: await api("/api/version"), checks, passed: true }, null, 2))
  console.log(`Workbench responsive: ${checks.length} checks passed; ${out}`)
} catch (error) {
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks, passed: false, error: String(error) }, null, 2))
  throw error
} finally {
  writeFileSync(join(out, "app.log"), appLog)
  await page?.send("Browser.close").catch(() => {})
  page?.close()
  for (const proc of [browser, app]) {
    if (!proc || proc.exitCode !== null) continue
    const done = new Promise((r) => proc.once("exit", r))
    proc.kill("SIGTERM")
    if (!(await Promise.race([done.then(() => true), sleep(2000).then(() => false)]))) { proc.kill("SIGKILL"); await done }
  }
  rmSync(temp, { recursive: true, force: true })
}
