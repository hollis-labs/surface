#!/usr/bin/env node
// Synthetic Requests browser checks: real renderers and SDK, fixture HTTP only, no app/data service.
import { browserFixtureAliases, collectionDirectory } from "../web/sources.mjs"
import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { injectedFixture } from "../../scripts/injected-fixture.mjs"
import { sleep } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
const outArg = process.argv.indexOf("--out")
const out = outArg < 0 ? undefined : resolve(process.argv[outArg + 1])
if (out) mkdirSync(out, { recursive: true })
const calls = []
let rejectAnswer = false
let holdAnswer
let failAlign = false
let proposalStatus = "proposed"
const proposal = () => ({ id: "p1", title: "Fixture proposal", summary: "Review the plan", subtype: "triage",
  proposed_by: "Planner", created_at: "2026-01-01T00:00:00Z", status: proposalStatus, rev: 1,
  payload: { buckets: [{ id: "todo", title: "Todo" }], triage_items: [] } })
const seat = { session: "s1", seat: "worker", seat_name: "Worker", title: "Fixture task", conversation_id: "c1",
  approval_id: "a1", tool: "write", description: "Write a fixture", input: { file: "fixture.txt" }, standing: true }
const card = { id: "q1", kind: "prompt", title: "Fixture question", source: "agent", payload: { question: "What next?" } }
const modules = [{ id: "chat", title: "Chat" }, { id: "align", title: "Align" }]
const entry = `
import React, { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Button } from "/src/components/ui/button.tsx"
import { RequestsWindow } from "/src/desk/RequestsWindow.tsx"
import { RequestSourcesContext } from "/src/desk/request-sources.tsx"
import { bindRequestSources } from "/src/sdk/requests.ts"
import { moduleApi } from "/src/desk/moduleApi.ts"
import { desk, loadManifest } from "/src/desk/store.ts"
import { loadSettings } from "/src/sdk/runtime.ts"
import { proposalRequests } from "@collection/align/web/requests.tsx"
import { seatApprovalRequests } from "@collection/chat/web/requests.tsx"
import "/src/index.css"
await loadManifest()
await loadSettings()
const params = new URLSearchParams(location.search)
const coreOnly = params.has("core")
const probe = params.has("probe")
const probeSource = {
  id: "requests", name: "Fixture", categories: ["question"], changeTopics: [],
  create({api}) {
    let done = false
    return {
      async load(signal) {
        await api.get("pending", {signal})
        return [{id:"fixture:probe", title:"Probe request", agent:"Fixture", category:"question", ageText:"now", done,
          expanded: {title:"Probe expanded", target:{view:"fixture", label:"Open fixture window"}},
          actions: done ? [] : [{id:"answer", label:"Source action", run: async () => {await api.post("answer"); done = true}}]}]
      },
      Renderer({item, run, expand, busy}) { return <div>Module fixture<Button onClick={expand}>Expand fixture</Button>{!item.done && <Button disabled={busy} onClick={() => run(item.actions[0].run)}>Answer fixture</Button>}</div> },
      ...(params.has("target") ? {} : {Expanded({api}) { return <div>Owning API: {api.url("expanded")}</div> }})
    }
  }
}
const bound = bindRequestSources({ fixture: { views: {}, requestSources: [probeSource] }, align: { views: {}, requestSources: [proposalRequests] }, chat: { views: {}, requestSources: [seatApprovalRequests] } }, coreOnly ? [] : probe ? ["fixture"] : ["align", "chat"], moduleApi)
const win = { id: "requests", view: "surface.requests", module: "surface", title: "Requests", args: { manual: true }, focused: true }
const root = createRoot(document.getElementById("root"))
window.unmountRequests = () => root.unmount()
root.render(<StrictMode><RequestSourcesContext.Provider value={bound}><RequestsWindow win={win} desk={desk} api={moduleApi("surface")} /></RequestSourcesContext.Provider></StrictMode>)
`
let page, fixture
try {
  const exceptions = []
  fixture = await injectedFixture({ aliases: browserFixtureAliases(), sources: [collectionDirectory()], entry: entry.replaceAll('"/src/', '"./src/').replaceAll('"/@fs/', '"'), resolveDir: join(root, "web"),
    onEvent(method, params) { if (method === "Runtime.exceptionThrown") exceptions.push(params) },
    async request(url, options) {
      const body = options.body ? JSON.parse(options.body) : undefined
      calls.push({path:url.pathname,method:options.method,body})
      const send = (value, status=200) => Response.json(value,{status})
      if (url.pathname === "/fixture-events") return send([])
      if (url.pathname === "/api/app") return send({name:"fixture",title:"Fixture",modules,views:[],commands:[]})
      if (url.pathname === "/api/settings") return send([{full_key:"chat.seat_names",value:{worker:"Builder"}}])
      if (url.pathname === "/api/cards") return send([card])
      if (url.pathname === "/api/cards/rules") return send([])
      if (url.pathname === "/api/m/fixture/answer") {
        if (holdAnswer) await holdAnswer
        if (rejectAnswer) return send({error:"Review the latest revision"},409)
      }
      if (url.pathname.startsWith("/api/m/fixture/")) return send([])
      if (url.pathname === "/api/m/chat/h/approvals") return send({approvals:[seat]})
      if (url.pathname === "/api/m/chat/h/approvals/answer") return send({results:[]})
      if (url.pathname === "/api/m/align/proposals") return failAlign ? send({error:"Fixture outage"},503) : send([proposal()])
      if (url.pathname === "/api/m/align/droppads") return send([])
      if (url.pathname === "/api/m/align/proposals/p1/decide") {proposalStatus=body.decision;return send({})}
      if (url.pathname === "/api/desk/actions") return send({window:{id:"pop-out"}})
      if (url.pathname === "/api/attend/settled") return options.method === "PUT" ? send({settled:body?.settled}) : send([])
      if (url.pathname === "/api/cite/resolve") return send({})
      throw Error(`Unexpected fixture request: ${url.pathname}`)
    }
  })
  page = fixture.page
  const base = fixture.base
  const ev = (expression) => page.evaluate(expression)
  const until = async (expression) => {
    for (let i = 0; i < 150; i++) { if (await ev(expression)) return; await sleep(100) }
    throw Error(`Timed out: ${expression}\n${await ev("document.body.innerText")}\n${JSON.stringify(exceptions)}`)
  }
  const clickText = (text) => ev(`(() => {
    const buttons = [...document.querySelectorAll('button,[role=menuitem]')].filter(e => e.getClientRects().length)
    const label = ${JSON.stringify(text)}
    const el = buttons.find(e => e.textContent.trim() === label || e.getAttribute("aria-label") === label)
      ?? buttons.find(e => e.textContent.trim().startsWith(label))
    if (!el) throw Error('Missing button: '+label)
    el.click()
  })()`)

  const select = (title) => ev(`(() => { const el = [...document.querySelectorAll('[role=option]')].find(e => e.textContent.includes(${JSON.stringify(title)})); if (!el) throw Error('Missing row'); el.click() })()`)
  const shot = async (name) => {
    if (!out) return
    const result = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(result.data, "base64"))
  }
  const key = async (key) => {
    const windowsVirtualKeyCode = key === "Tab" ? 9 : 13
    for (const type of ["keyDown", "keyUp"])
      await page.send("Input.dispatchKeyEvent", {type, key, code:key, windowsVirtualKeyCode, ...(key === "Enter" && type === "keyDown" ? {text:"\r"} : {})})
  }
  const tabTo = async (condition) => {
    for (let i = 0; i < 40; i++) {
      if (await ev(condition)) return
      await key("Tab")
    }
    throw Error("Could not tab to " + condition)
  }
  const probeRow = 'document.activeElement.dataset.requestId === "fixture:probe"'
  const answerButton = 'document.activeElement.matches("button") && document.activeElement.textContent === "Answer fixture"'
  const detailFocused = 'document.activeElement.matches("[data-requests-pane]")'
  const resize = width => page.send("Emulation.setDeviceMetricsOverride", {width, height:900, deviceScaleFactor:1, mobile:false})
  for (const width of [1280, 390]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false })
    calls.length = 0
    await page.navigate(`${base}/requests-fixture?core`)
    await until("document.body.innerText.includes('Fixture question')")
    await sleep(100)
    assert(!calls.some((c) => c.path.startsWith("/api/m/")), `${width}: core-only must never fetch optional modules`)
    await shot(`core-${width}`)

    await page.navigate(`${base}/requests-fixture?probe`)
    await until("document.body.innerText.includes('Probe request')")
    await select("Probe request")
    await until("document.body.innerText.includes('Module fixture')")
    await clickText("Expand fixture")
    await until("document.body.innerText.includes('Owning API: /api/m/fixture/expanded')")
    await clickText("Back")
    // Start with real focus. Neither selecting a row nor a synthetic click ensures that.
    await tabTo(probeRow)
    for (const next of [width === 390 ? 1280 : 390, width]) {
      await resize(next)
      await until(`[...document.querySelectorAll("[data-requests-pane] button")].some(b => b.textContent === "Requests") === ${next === 390}`)
      assert(await ev(probeRow), "resize keeps keyboard focus on the same queue row")
    }
    await key("Enter")
    await tabTo(answerButton)
    rejectAnswer = true
    let release
    holdAnswer = new Promise(resolve => { release = resolve })
    await key("Enter")
    await until('[...document.querySelectorAll("button:disabled")].some(b => b.textContent === "Answer fixture")')
    await key("Tab")
    await ev("window.movedTo = document.activeElement; true")
    assert(await ev("window.movedTo !== document.body"), "user can move while waiting")
    release()
    holdAnswer = undefined
    await until("!!document.querySelector('[role=alert]')")
    assert(await ev("document.activeElement === window.movedTo"), "failed action respects the new focus")
    await tabTo(answerButton)
    await key("Enter")
    await until("!!document.querySelector('[role=alert]')")
    await until('document.activeElement.matches("button") && document.activeElement.textContent.trim() === "Retry"')
    rejectAnswer = false
    calls.length = 0
    await key("Enter")
    await until(detailFocused)
    await until('!document.querySelector("[role=alert]")')
    assert(await ev(`!!document.querySelector("[data-request-id='fixture:probe'][aria-selected=true]")`), "same request is selected after reload")
    assert(calls.some(c => c.path.endsWith("/pending")), "Retry fetched the current revision")
    assert(!calls.some(c => c.path.endsWith("/answer")), "Retry must only reload")
    await key("Tab")
    assert(await ev('!!document.activeElement.closest("[data-requests-pane]")'), "Tab continues inside the current request")
    await tabTo(answerButton)
    await key("Enter")
    await until("!document.body.innerText.includes('Answer fixture') && document.body.innerText.includes('1 waiting')")
    await until(detailFocused)
    assert(calls.some((c) => c.path === "/api/m/fixture/answer"), "renderer action uses queue runner and owning API")
    await page.navigate(`${base}/requests-fixture?probe&target`)
    await until("document.body.innerText.includes('Probe request')")
    await select("Probe request")
    await clickText("Expand fixture")
    await sleep(100)
    assert(calls.some((c) => c.path === "/api/desk/actions" && c.body?.view === "fixture"), "target-only expansion opens its declared view")

    proposalStatus = "proposed"
    failAlign = true
    await page.navigate(`${base}/requests-fixture`)
    await until("document.body.innerText.includes('Could not load Align') && document.body.innerText.includes('Run: write')")
    failAlign = false
    // Activate the first rendered proposal immediately. Polling for it can miss
    // a row that takes a click and then disappears behind the arrivals marker.
    await ev(`(() => {
      const observer = new MutationObserver(() => {
        const proposal = [...document.querySelectorAll('[role=option]')].find(el => el.textContent.includes("Fixture proposal"))
        if (!proposal) return
        observer.disconnect()
        proposal.click()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })()`)
    await clickText("Retry")
    await until("document.body.innerText.includes('Fixture proposal') && !document.body.innerText.includes('Could not load')")
    await until("document.body.innerText.includes('Open the full board')")
    await shot(`proposal-${width}`)
    await clickText("Open the full board")
    await until("document.body.innerText.includes('Proposal Board')")
    assert(calls.some((c) => c.path === "/api/m/align/droppads"), "expanded board loads from Align")
    await shot(`board-${width}`)
    if (width === 390) {
      await clickText("More actions")
      await until("[...document.querySelectorAll('[role=menuitem]')].some(e => e.textContent.includes('Open in Align window'))")
    }
    await clickText("Open in Align window")
    await sleep(100)
    assert(calls.some((c) => c.path === "/api/desk/actions" && c.body?.view === "align"), "pop-out targets Align")
    await clickText("Back")
    await until("document.body.innerText.includes('Open the full board')")
    await clickText("Later")
    await until("document.body.innerText.includes('held')")
    if (width === 1280) {
      await ev(`(() => { const input = document.querySelector('input[placeholder^="Other:"]'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, 'Please revise'); input.dispatchEvent(new Event('input', {bubbles:true})) })()`)
      await clickText("Send")
    } else {
      await ev(`(() => { const queue = document.querySelector('#root > div'); queue.focus(); queue.dispatchEvent(new KeyboardEvent('keydown', {key:'2',bubbles:true})) })()`)
    }
    await until("!document.body.innerText.includes('Send back')")
    assert.equal(proposalStatus, "changes_requested")
    if (width === 1280) assert(calls.some((c) => c.path === "/api/m/align/proposals/p1/decide" && c.body?.note === "Please revise"), "proposal note is sent through the module controls")
    if (width === 390) await clickText("Requests")
    await select("Run: write")
    await until("document.body.innerText.includes('TOOL INPUT')")
    await shot(`approval-${width}`)
    await clickText("Always allow for session")
    await until("document.body.innerText.includes('1 waiting')")
    assert(calls.some((c) => c.path === "/api/m/chat/h/approvals/answer" && c.body?.scope === "conversation"), "standing action preserves conversation scope")
    if (width === 390) await clickText("Requests")
    const doneButton = await ev(`JSON.stringify([...document.querySelectorAll('button')].map(e=>e.textContent.trim()).find(t=>t.startsWith('Show done')))`)
    await clickText(JSON.parse(doneButton))
    await until("document.body.innerText.includes('Approved for session')")
    assert(!calls.some((c) => c.path.startsWith("/api/m/surface/")), "Requests never binds module calls to surface")
    await clickText("By agent")
    await until("document.body.innerText.includes('Builder · Fixture task')")
    await shot(`by-agent-${width}`)
    await clickText("Work through")
    await until("document.body.innerText.includes('1 of 1 waiting')")
    await shot(`work-through-${width}`)
    const before = calls.length
    await ev("window.unmountRequests()")
    await sleep(3700)
    assert.equal(calls.length, before, "unmount disposes source subscription")
    console.log(`Requests ${width}px: core-only, generic renderer/action/API/target, keyboard focus on resize/rejection/retry/success, preview/board/back/pop-out, hold/decisions/notes/keyboard, retained answers, by-agent, work-through, disposal pass`)
  }
  assert.deepEqual(exceptions, [], "no uncaught browser exceptions")
  assert.deepEqual(fixture.errors, [], "no unexpected transport")
} finally {
  await fixture?.close()
}
