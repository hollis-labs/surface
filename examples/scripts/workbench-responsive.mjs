#!/usr/bin/env node
// Real compiled demo + disposable library. No model calls or live app data.
// Run after `make demo`; failures stop CI. Optional --out keeps captures/report.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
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
  await api(`/api/m/workbench/agents/${agent.id}/files`, "PUT", { changes: { "context/review-context-with-a-long-readable-filename.md": "# Selected context\n\n" + "Long context line for narrow editing. ".repeat(30) }, note: "Seed context and history detail" })
  const other = await api("/api/m/workbench/agents", "POST", { name: "isolated-agent-b", template: "embedded" })
  for (let i=0;i<18;i++) await api("/api/m/workbench/agents", "POST", { name: `library-fixture-${i}`, template: "embedded" })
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
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(temp, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
  page = await openPage(cdp)
  await page.send("Page.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s) => {
    for (let i = 0; i < 100; i++) { if (await ev(s)) return; await sleep(100) }
    throw new Error(`Browser condition timed out: ${s}`)
  }
  const click = async (s) => {
    // Reopening the narrow editor can still be settling when its controls
    // exist. Wait for a stable, hit-testable target before the one real click.
    const box = await ev(`(async()=>{
      const el=(${s})
      if(!el) throw Error("Missing target")
      const reveal = () => el.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"})
      reveal()
      let last, hit
      const deadline=performance.now()+5000
      do {
        await new Promise(resolve=>requestAnimationFrame(resolve))
        const r=el.getBoundingClientRect()
        const x=r.x+r.width/2,y=r.y+r.height/2
        hit=document.elementFromPoint(x,y)
        if(el.contains(hit) && last?.x===x && last?.y===y) return {x,y}
        // An editor transition may move the strip after the first scroll.
        // Reveal a displaced control again, never click through an overlay.
        if (!hit && r.width && r.height) reveal()
        last=el.contains(hit) ? {x,y} : null
      } while(el.isConnected && performance.now()<deadline)
      throw Error("Unstable or obscured target: "+el.textContent.trim().slice(0,60)+" at "+JSON.stringify(el.getBoundingClientRect())+" hit "+hit?.tagName)
    })()`)
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
    await sleep(150)
  }
  const viewport = async (width) => { await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200) }
  const shot = async (name) => { const r = await page.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64")) }
  const lib = `(document.querySelector('aside[aria-label="Agent library"]') || document.querySelector('aside'))`
  const editor = `(document.querySelector('main[aria-label="Agent editor"]') || document.querySelector('main'))`
  const tabs = `[...document.querySelectorAll('[aria-label="Agent sections"] [role=tab]')]`
  const button = (text) => `[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)} && x.getBoundingClientRect().width>0)`
  const key = async (key, code, windowsVirtualKeyCode) => {
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode })
    await sleep(30)
  }
  const hiddenPane = async (pane, label) => {
    check(`${label}: hidden controls cannot take focus`, await ev(`(()=>{const before=document.activeElement; (${pane}).querySelector('button,input,textarea,a')?.focus();return document.activeElement===before})()`))
    for (let i=0;i<24;i++) {
      await key("Tab", "Tab", 9)
      assert(await ev(`!(${pane}).contains(document.activeElement)`), `${label}: hidden pane entered tab order`)
    }
    check(`${label}: excluded from sequential keyboard navigation`, true)
    check(`${label}: excluded from pointer hit tests`, await ev(`(()=>{for(let x=20;x<innerWidth;x+=50)for(let y=80;y<innerHeight;y+=50)if((${pane}).contains(document.elementFromPoint(x,y)))return false;return true})()`))
  }
  await viewport(390)
  await page.send("Page.navigate", { url: base })
  await until(`!!document.querySelector('[href="#agent-${agent.id}"]')`)
  check("unselected narrow window shows full library", await ev(`${lib}.getBoundingClientRect().width>340 && ${editor}.getBoundingClientRect().width===0`))
  await hiddenPane(editor, "unselected editor")
  await shot("library-390")
  await ev(`document.querySelector('[data-agent-id="${agent.id}"]').scrollIntoView({block:'nearest'}); window.libraryTop=${lib}.querySelector('ul').scrollTop; void 0`)
  await click(`document.querySelector('[data-agent-id="${agent.id}"]')`)
  await until(`!!document.querySelector('[data-agent-heading]') && !!${editor}.querySelector('textarea')`)
  check("selected narrow editor has full width", await ev(`${editor}.getBoundingClientRect().width>340 && ${lib}.getBoundingClientRect().width===0`))
  await hiddenPane(lib, "library behind editor")
  await ev(`window.draftNode=${editor}.querySelector('textarea'); window.draftText=window.draftNode.value+'\\nDraft survives navigation.'; window.draftNode.focus(); window.draftNode.select()`)
  await page.send("Input.insertText", { text: await ev("window.draftText") })
  await click(button("Agents"))
  check("Back preserves library scroll position", await ev(`Math.abs(${lib}.querySelector('ul').scrollTop-window.libraryTop)<2`))
  check("library navigation restores selected-row focus", await ev(`document.activeElement.getAttribute('data-agent-id')===${JSON.stringify(agent.id)}`))
  await hiddenPane(editor, "mounted dirty editor behind library")
  await click(button("Back to editor"))
  check("editor navigation restores heading focus", await ev("document.activeElement.hasAttribute('data-agent-heading')"))
  await viewport(1280)
  await ev(`document.querySelector('[data-agent-id="${agent.id}"]').focus()`)
  await viewport(390)
  check("resize relocates focus from a newly hidden library row", await ev(`${editor}.contains(document.activeElement) && document.activeElement.getBoundingClientRect().width>0`))
  await ev("window.draftNode.focus()")
  for (const width of [1280, 390, 1280, 390]) {
    await viewport(width)
    check(`draft and editor instance survive resize to ${width}`, await ev(`${editor}.querySelector('textarea')===window.draftNode && window.draftNode.value===window.draftText`))
    check(`resize to ${width} retains visible editor focus`, await ev("document.activeElement===window.draftNode"))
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
  await click(`${tabs}.find(x=>x.textContent.trim()==='History')`)
  await click(`document.querySelector('a[href="#v1"]')`)
  await until(`${editor}.textContent.includes('1 files differ')`)
  check("selected history diff fits narrow editor", await ev(`${editor}.scrollWidth<=${editor}.clientWidth+1`))
  await shot("history-selected-390")
  await click(`${tabs}.find(x=>x.textContent.trim()==='Context')`)
  await click(button("review-context-with-a-long-readable-filename.md"))
  await until(`[...${editor}.querySelectorAll('textarea')].some(x=>x.value.includes('Selected context'))`)
  const contextArea = `[...${editor}.querySelectorAll('textarea')].find(x=>x.value.includes('Selected context'))`
  await ev(`(${contextArea}).scrollIntoView({block:'center'})`)
  check("selected long context file fits narrow editor", await ev(`${editor}.scrollWidth<=${editor}.clientWidth+1`))
  await shot("context-selected-390")
  await ev(`window.contextNode=(${contextArea}); void 0`)
  await viewport(1280); await viewport(390)
  await click(button("Agents")); await click(`document.querySelector('[data-agent-id="${agent.id}"]')`)
  // The inactive pane stays mounted. Its selected tab and textarea alone
  // cannot tell us that the editor has returned and restored heading focus.
  await until(`${editor}.getBoundingClientRect().width>0 && document.activeElement.hasAttribute('data-agent-heading')`)
  check("nondefault tab and nested context survive Back/reopen and resize", await ev(`${tabs}.some(x=>x.getAttribute('aria-selected')==='true' && x.textContent==='Context') && (${contextArea})===window.contextNode`))
  await click(`${tabs}.find(x=>x.textContent.trim()==='Evals')`)
  await until(`${tabs}.some(x=>x.textContent.trim()==='Evals' && x.getAttribute('aria-selected')==='true')`)
  const runLink = `document.querySelector('a[href="#run-${run.id}"]')`
  await until(`${runLink}?.getBoundingClientRect().height > 0`)
  await ev(`${runLink}.scrollIntoView({block:"center"})`)
  await until(`(()=>{const link=${runLink}; const r=link.getBoundingClientRect(); return link.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`)
  await click(runLink)
  await until(`${editor}.textContent.includes('Run ${run.id}')`)
  await ev(`[...${editor}.querySelectorAll('h3')].find(x=>x.textContent==='Run ${run.id}').scrollIntoView({block:'start'})`)
  check("selected offline eval result fits narrow editor", await ev(`${editor}.scrollWidth<=${editor}.clientWidth+1`))
  await shot("eval-selected-390")
  await click(`${tabs}.find(x=>x.textContent.trim()==='Prompt')`)
  await viewport(1280)
  await shot("editor-1280")
  await api("/api/desk/actions", "POST", { type: "float", id: win })
  await api("/api/desk/actions", "POST", { type: "rect", id: win, rect: { x: 100, y: 80, w: 440, h: 720 } })
  await sleep(400)
  check("440px floating window uses narrow layout at 1280 viewport", await ev(`${lib}.getBoundingClientRect().width===0 && ${editor}.getBoundingClientRect().width>390 && ${editor}.getBoundingClientRect().width<450`))
  check("draft survives floating-window transition", await ev(`${editor}.querySelector('textarea').value===window.draftText`))
  await shot("editor-floating-440")
  // 1280 physical pixels at 200% browser-equivalent CSS viewport and DPR.
  // This is layout zoom emulation, not a claim about native browser shortcut handling.
  await api("/api/desk/actions", "POST", { type: "rect", id: win, rect: { x: 0, y: 0, w: 620, h: 430 } })
  await page.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 450, deviceScaleFactor: 2, mobile: false })
  await sleep(250)
  check("200%-equivalent zoom keeps Save and Back reachable", await ev(`(()=>{const es=[${button("Save")},${button("Agents")}];return es.every(x=>{const r=x.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})})()`))
  await shot("editor-200pct-equivalent")
  await viewport(390)
  await api("/api/desk/actions", "POST", { type: "rect", id: win, rect: { x: 0, y: 0, w: 370, h: 800 } })
  await click(button("Agents"))
  await click(`document.querySelector('[data-agent-id="${other.id}"]')`)
  await until(`!!document.querySelector('[role=alertdialog],[role=dialog]') && document.body.textContent.includes('Discard unsaved changes?')`)
  await key("Escape", "Escape", 27)
  await until(`![...document.querySelectorAll('[role=alertdialog],[role=dialog]')].some(x=>x.getBoundingClientRect().width>0)`)
  await click(button("Back to editor"))
  await until(`${editor}.getBoundingClientRect().width>0`)
  check("cancelled dirty A to B switch retains A draft", await ev(`${editor}.querySelector('textarea').value===window.draftText && document.querySelector('[data-agent-heading]').textContent.includes(${JSON.stringify(agent.id)})`))
  await click(button("Agents"))
  await click(`document.querySelector('[data-agent-id="${other.id}"]')`)
  await click(button("Discard and switch"))
  await until(`!!document.querySelector('[data-agent-heading]') && document.querySelector('[data-agent-heading]').textContent.includes(${JSON.stringify(other.id)})`)
  await click(`${tabs}.find(x=>x.textContent.trim()==='Prompt')`)
  check("confirmed A to B switch never carries A fields", await ev(`!${editor}.querySelector('textarea').value.includes('Draft survives navigation.') && ${editor}.querySelector('section input').value===${JSON.stringify(other.name)}`))
  check("discarded A draft was never saved", (await api(`/api/m/workbench/agents/${agent.id}`)).agent.version===saved.agent.version)
  await shot("agent-b-isolated-390")
  writeFileSync(join(out, "report.json"), JSON.stringify({ version: await api("/api/version"), checks, passed: true }, null, 2))
  console.log(`Workbench responsive: ${checks.length} checks passed; ${out}`)
} catch (error) {
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks, passed: false, error: String(error) }, null, 2))
  throw error
} finally {
  writeFileSync(join(out, "app.log"), appLog)
  await page?.send("Browser.close").catch(() => {})
  page?.close()
  await stopAndRemove([browser, app], temp)
}
