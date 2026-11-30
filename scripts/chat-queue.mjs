#!/usr/bin/env node
// A chat message queued while the agent works is never silently lost: not when another window
// comes to the front, not when the chat window closes, not when the page reloads. Before the fix
// the queue lived in the chat view's runtime and went with it when the view unmounted.
//
// Runs the real compiled demo with a disposable data directory against a fake seat host served
// from this script (no real seat host is ever used), in headless Chrome at 1280 and 390. The
// fake host speaks only what the chat window and packages/chat need, lets the script start and
// end the agent's run, and records every turn submitted to it. Run after `make demo`; failures
// stop CI. Optional --out keeps captures and the report.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-chat-queue-check") : process.argv[arg + 1])
const demo = process.env.DESK_DEMO || join(root, "bin/demo")
const temp = mkdtempSync(join(tmpdir(), "surface-chat-queue-"))
const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
assert(chrome, "Chrome is required for the chat queue check")
assert(existsSync(demo), "Build the demo first: make demo")
mkdirSync(out, { recursive: true })

/** How long to watch for a second, duplicate send after the first one arrived. */
const SETTLE_MS = 1500

/**
 * A seat host in memory: one continuity seat with one session, its conversation on the
 * agent/chat wire (open, attach, detach, history, the event stream, lease, turns, cancel), and
 * the seat list the chat window polls. Modelled on packages/chat/test/fake-host.ts.
 */
function fakeSeatHost(token) {
  const SESSION = "queue-session"
  const conv = {
    id: "conv-1",
    log: [],
    holder: null,
    activeRun: null,
    finished: new Set(),
    attachments: new Map(),
    subs: new Set(),
  }
  let n = 0
  const id = (p) => `${p}${++n}`
  /** Every turn submitted, accepted or not, in order. */
  const turns = []
  const refused = []
  const publish = (events) => {
    for (const e of events) {
      const ev = { v: "chatstream/1", time: new Date().toISOString(), ...e, seq: conv.log.length + 1 }
      conv.log.push(ev)
      if (ev.verb === "run.start") conv.activeRun = ev.run_id
      if (["run.finish", "run.error", "run.abort"].includes(ev.verb)) {
        conv.finished.add(ev.run_id)
        if (conv.activeRun === ev.run_id) conv.activeRun = null
      }
      for (const s of [...conv.subs]) if (!(s.committed && ev.verb === "part.delta")) s.push(ev)
    }
  }
  const says = (run, text) => [
    { verb: "message.start", run_id: run, role: "assistant", message_id: `${run}-a` },
    { verb: "part.start", run_id: run, part_id: `${run}-p`, kind: "text" },
    { verb: "part.delta", run_id: run, part_id: `${run}-p`, text },
    { verb: "part.end", run_id: run, part_id: `${run}-p`, final: { text } },
    { verb: "message.end", run_id: run, message_id: `${run}-a` },
    { verb: "run.finish", run_id: run, reason: "stop" },
  ]
  const lease = (attachment) => {
    conv.holder = attachment
    publish([{ verb: "activity", run_id: "", kind: "chat.lease", value: { state: "acquired", attachment } }])
  }
  const session = () => ({
    id: SESSION,
    seat: "queue-seat",
    title: "Queue check",
    created_at: "2026-01-01T00:00:00Z",
    conversation_id: conv.id,
    state: conv.activeRun ? "running" : "idle",
    active_run: conv.activeRun ?? undefined,
    last_event_at: conv.log.at(-1)?.time,
  })

  const send = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" })
    res.end(body === undefined ? "" : JSON.stringify(body))
  }
  const readBody = (req) =>
    new Promise((ok) => {
      let raw = ""
      req.on("data", (b) => {
        raw += b
      })
      req.on("end", () => {
        try {
          ok(raw ? JSON.parse(raw) : {})
        } catch {
          ok({})
        }
      })
    })

  let unauthorized = 0
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://fake")
    const method = req.method
    // The module's status check asks for health without the token, as it does of a real host.
    if (url.pathname === "/health") return send(res, 200, { ok: true })
    if (req.headers.authorization !== `Bearer ${token}`) {
      unauthorized++
      return send(res, 401, { code: "unauthorized", message: "no token" })
    }
    const body = method === "GET" ? {} : await readBody(req)
    const path = url.pathname
    if (path === "/seats" && method === "GET")
      return send(res, 200, {
        host: "fake seat host",
        seats: [
          {
            seat: "queue-seat",
            name: "Queue agent",
            shape: "continuity",
            max_sessions: 1,
            adapter: "fake",
            sessions: [session()],
          },
        ],
      })
    if (path === "/approvals" && method === "GET") return send(res, 200, { approvals: [] })
    if (!path.startsWith("/chat/v1/")) return send(res, 404, { code: "not_found", message: "not in the fake host" })

    const seg = path.slice("/chat/v1/".length).split("/").filter(Boolean)
    if (seg[0] === "agents" && seg[1] === SESSION && seg[2] === "conversation" && !seg[3] && method === "POST")
      return send(res, 200, {
        conversation_id: conv.id,
        head: conv.log.length,
        active_run: conv.activeRun,
        lease: conv.holder ? { attachment: conv.holder } : null,
        generation: 1,
        capabilities: { deltas: true },
      })
    if (seg[0] !== "conversations" || seg[1] !== conv.id)
      return send(res, 404, { code: "not_found", message: "no such conversation" })
    const known = (a) => conv.attachments.has(String(a))
    const stale = () => send(res, 409, { code: "stale_attachment", message: "attach again", generation: 1 })

    if (!seg[2] && method === "GET")
      return send(res, 200, {
        conversation_id: conv.id,
        head: conv.log.length,
        active_run: conv.activeRun,
        lease: conv.holder ? { attachment: conv.holder } : null,
        generation: 1,
      })
    if (seg[2] === "attachments" && !seg[3] && method === "POST") {
      const a = id("att-")
      conv.attachments.set(a, { role: body.role, stream: body.stream })
      return send(res, 201, { attachment_id: a, head: conv.log.length, generation: 1 })
    }
    if (seg[2] === "attachments" && seg[3] && method === "DELETE") {
      conv.attachments.delete(seg[3])
      if (conv.holder === seg[3]) {
        conv.holder = null
        publish([{ verb: "activity", run_id: "", kind: "chat.lease", value: { state: "released", attachment: seg[3] } }])
      }
      for (const s of [...conv.subs]) if (s.attachment === seg[3]) s.close()
      return send(res, 204)
    }
    if (seg[2] === "history" && method === "GET") {
      const runs = Number(url.searchParams.get("runs") || 13)
      const before = Number(url.searchParams.get("before") || 0) || conv.log.length + 1
      const through = Number(url.searchParams.get("through") || 0)
      const log = conv.log.filter((ev) => ev.seq < before)
      const starts = log.filter((ev) => ev.verb === "run.start").map((ev) => ev.seq)
      if (!starts.length) return send(res, 200, { events: null, from: 0, head: conv.log.length, more: false })
      let first = Math.max(0, starts.length - runs)
      if (through) while (first > 0 && (starts[first] ?? 0) > through) first--
      const from = starts[first] ?? 0
      const events = log.filter((ev) => ev.seq >= from && !(ev.verb === "part.delta" && conv.finished.has(ev.run_id)))
      return send(res, 200, { events, from, head: conv.log.length, more: first > 0 })
    }
    if (seg[2] === "search" && method === "GET") return send(res, 200, { hits: [] })
    if (seg[2] === "events" && method === "GET") {
      const a = url.searchParams.get("attachment")
      if (!known(a)) return stale()
      const resume = req.headers["last-event-id"]
      const after = url.searchParams.get("after")
      const from = resume !== undefined ? Number(resume) : after === "head" ? conv.log.length : Number(after ?? 0)
      const committed = conv.attachments.get(a).stream === "committed"
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" })
      res.flushHeaders()
      const push = (ev) => res.write(`id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`)
      for (const ev of conv.log.slice(from)) {
        if (ev.verb === "part.delta" && (committed || conv.finished.has(ev.run_id))) continue
        push(ev)
      }
      const sub = {
        attachment: a,
        committed,
        push,
        close: () => {
          conv.subs.delete(sub)
          res.end()
        },
      }
      conv.subs.add(sub)
      req.on("close", () => conv.subs.delete(sub))
      return
    }
    if (!known(body.attachment)) return stale()
    if (seg[2] === "lease" && seg[3] === "takeover" && method === "POST") {
      lease(body.attachment)
      return send(res, 200, { attachment: conv.holder })
    }
    if (seg[2] === "lease" && !seg[3] && method === "POST") {
      if (conv.holder && conv.holder !== body.attachment)
        return send(res, 409, { code: "lease_held", message: "another attachment holds the input" })
      if (!conv.holder) lease(body.attachment)
      return send(res, 200, { attachment: conv.holder })
    }
    if (seg[2] === "turns" && method === "POST") {
      const turn = { text: body.text, request_id: body.request_id, at: Date.now() }
      if (conv.holder && conv.holder !== body.attachment) {
        refused.push({ ...turn, code: "lease_required" })
        return send(res, 403, { code: "lease_required", message: "another attachment holds the input" })
      }
      if (conv.activeRun) {
        refused.push({ ...turn, code: "run_active" })
        return send(res, 409, { code: "run_active", message: "a run is going" })
      }
      turns.push(turn)
      if (!conv.holder) lease(body.attachment)
      const run = id("run-")
      publish([
        { verb: "run.start", run_id: run },
        { verb: "message.start", run_id: run, role: "user", message_id: `${run}-u`, meta: { request_id: body.request_id } },
        { verb: "part.start", run_id: run, part_id: `${run}-u1`, kind: "text" },
        { verb: "part.end", run_id: run, part_id: `${run}-u1`, final: { text: body.text } },
        { verb: "message.end", run_id: run, message_id: `${run}-u` },
      ])
      send(res, 202, { run_id: run, cursor: conv.log.length })
      // The agent answers at once and is free again.
      setTimeout(() => publish(says(run, `Noted (${turns.length}).`)), 150)
      return
    }
    if (seg[2] === "runs" && seg[4] === "cancel" && method === "POST") {
      publish([{ verb: "run.abort", run_id: seg[3] }])
      return send(res, 204)
    }
    return send(res, 404, { code: "not_found", message: "not in the fake host" })
  })

  return {
    SESSION,
    server,
    turns,
    refused,
    unauthorized: () => unauthorized,
    /** The agent starts working (a run started elsewhere): it is still writing. */
    startRun() {
      assert(!conv.activeRun, "fake host: a run is already going")
      const run = id("run-")
      publish([
        { verb: "run.start", run_id: run },
        { verb: "message.start", run_id: run, role: "assistant", message_id: `${run}-a` },
        { verb: "part.start", run_id: run, part_id: `${run}-p`, kind: "text" },
        { verb: "part.delta", run_id: run, part_id: `${run}-p`, text: "Working on it" },
      ])
      return run
    },
    /** The run in progress finishes. */
    endRun() {
      const run = conv.activeRun
      assert(run, "fake host: no run is going")
      publish([
        { verb: "part.end", run_id: run, part_id: `${run}-p`, final: { text: "Working on it: done." } },
        { verb: "message.end", run_id: run, message_id: `${run}-a` },
        { verb: "run.finish", run_id: run, reason: "stop" },
      ])
    },
    running: () => conv.activeRun !== null,
    close() {
      for (const s of [...conv.subs]) s.close()
      server.closeAllConnections?.()
      server.close()
    },
  }
}

/** A second tab in the same browser (same origin, so the same local storage), over its own CDP connection. */
async function openTab(cdpPort, url) {
  const r = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })
  assert(r.ok, `open a second tab: ${r.status}`)
  const target = await r.json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ok, no) => {
    ws.onopen = ok
    ws.onerror = no
  })
  let id = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data)
    const p = m.id && pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    clearTimeout(p.timer)
    m.error ? p.no(new Error(JSON.stringify(m.error))) : p.ok(m.result)
  }
  const send = (method, params = {}) =>
    new Promise((ok, no) => {
      const key = ++id
      const timer = setTimeout(() => {
        pending.delete(key)
        no(new Error(`CDP timed out: ${method}`))
      }, 20000)
      pending.set(key, { ok, no, timer })
      ws.send(JSON.stringify({ id: key, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "Browser evaluation failed")
    return r.result.value
  }
  return {
    send,
    evaluate,
    /** Close the tab the way a person does: the page goes (pagehide), then the connection. */
    close: async () => {
      await send("Page.close").catch(() => undefined)
      ws.close()
    },
  }
}

let app, browser, page, host, tabB
let appLog = ""
const checks = []
const check = (name, value) => {
  assert(value, name)
  checks.push(name)
  console.log(`ok: ${name}`)
}
try {
  // A fresh bearer for each run: the module must read it from its key file and send it.
  const bearer = randomUUID()
  host = fakeSeatHost(bearer)
  const hostPort = await freePort()
  await new Promise((ok) => host.server.listen(hostPort, "127.0.0.1", ok))
  const keyFile = join(temp, "seat-host-token")
  writeFileSync(keyFile, `${bearer}\n`)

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
    return r.status === 204 ? undefined : r.json()
  }
  const act = (a) => api("/api/desk/actions", "POST", a)
  // The chat module talks to the fake host, with its token from a file in the temp directory.
  await api("/api/settings/chat.url", "PUT", { value: `http://127.0.0.1:${hostPort}` })
  await api("/api/settings/chat.key_file", "PUT", { value: keyFile })
  const status = await api("/api/m/chat/status")
  assert(status.reachable, `the chat module reaches the fake seat host: ${JSON.stringify(status)}`)

  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(temp, "chrome")}`, "about:blank"], { stdio: "ignore" })
  page = await openPage(cdp)
  await page.send("Page.enable")
  const ev = (s) => page.evaluate(s)
  const untilOn = async (tab, s, what = s, tries = 100) => {
    for (let i = 0; i < tries; i++) {
      if (await tab.evaluate(s)) return true
      await sleep(100)
    }
    throw new Error(`Browser condition timed out: ${what}`)
  }
  const until = (s, what = s, tries = 100) => untilOn(page, s, what, tries)
  const waitHost = async (fn, what) => {
    for (let i = 0; i < 100; i++) {
      if (fn()) return
      await sleep(100)
    }
    throw new Error(`Fake host condition timed out: ${what}`)
  }
  const viewport = async (width, tab = page) => {
    await tab.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(200)
  }
  const shot = async (name, tab = page) => {
    const r = await tab.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64"))
  }
  const draws = `(()=>{const r=document.getElementById('root'); return !!r && r.children.length>0 && !!document.querySelector('.flexlayout__layout') && !document.body.innerText.includes('could not be arranged')})()`
  const reload = async () => {
    await page.send("Page.reload")
    await sleep(500)
    await until(draws, "the desk draws after reload")
  }

  // What a person sees of the chat: the composers drawn, what each shows as queued, the thread.
  const visible = `(el)=>{const r=el.getBoundingClientRect(); return r.width>0 && r.height>0}`
  const composers = `[...document.querySelectorAll('textarea[aria-label="Message"]')].filter(${visible})`
  const chatShown = `(${composers}.length>0)`
  const chatGone = `(document.querySelectorAll('textarea[aria-label="Message"]').length===0)`
  const working = `${composers}.some(t=>t.placeholder.includes('is working'))`
  // Each composer's queued messages, read from the line above it.
  const queuedLists = `${composers}.map(t=>{const box=t.closest('form')?.parentElement; const label=[...(box?.querySelectorAll('span')??[])].find(s=>s.textContent.trim().startsWith('queued: sent when the agent finishes')); return label ? [...label.parentElement.children].filter(c=>c!==label && c.tagName!=='BUTTON').map(c=>c.textContent.trim()) : []})`
  const queuedEverywhere = (text) => `(()=>{const q=${queuedLists}; return q.length>0 && q.every(l=>l.includes(${JSON.stringify(text)}))})()`
  const queuedNowhere = (text) => `(()=>${queuedLists}.every(l=>!l.includes(${JSON.stringify(text)})))()`
  const inThread = (text) => `[...document.querySelectorAll('[data-slot="conversation-content"]')].filter(${visible}).some(c=>c.textContent.includes(${JSON.stringify(text)}))`
  const sentCount = (text) => host.turns.filter((t) => t.text === text).length
  const attempts = (text) => sentCount(text) + host.refused.filter((t) => t.text === text).length
  /** The fake host receives the text, then nothing more for a while: exactly once. */
  const sentOnce = async (text, label) => {
    await waitHost(() => sentCount(text) > 0, `${label}: the queued message reaches the agent`)
    await sleep(SETTLE_MS)
    check(`${label}: the agent receives the queued message exactly once (${attempts(text)} submit)`, sentCount(text) === 1 && attempts(text) === 1)
  }

  const typeAndSend = async (text) => {
    const box = await ev(`(()=>{const t=${composers}[0]; t.focus(); const r=t.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
    await page.send("Input.insertText", { text })
    for (const type of ["keyDown", "keyUp"])
      await page.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) })
    await sleep(200)
  }
  const startWorking = async () => {
    if (!host.running()) host.startRun()
  }

  // The desk: a scratch window to bring to the front, and the chat window on the fake session.
  const scratch = (await act({ type: "open", view: "scratch" })).window
  const openChat = async () => (await act({ type: "open", view: "chat", args: { session: host.SESSION } })).window
  let chat = await openChat()
  const front = async (win) => {
    await act({ type: "focus", id: win.id })
    await sleep(300)
  }
  const toFront = async (win, label) => {
    await front(win)
    if (win.view === "chat") await until(chatShown, `${label}: the chat window is in front`)
    else await until(chatGone, `${label}: another window in front, the chat view is gone`)
  }

  for (const width of [1280, 390]) {
    const at = (s) => `${width}: ${s}`
    const msg = (n) => `queued ${n} at ${width}`
    await viewport(width)
    await page.send("Page.navigate", { url: base })
    await until(draws, at("first load draws"))
    await toFront(chat, at("start"))

    // 1. The agent works; a message typed now queues and nothing is sent.
    await startWorking()
    await until(working, at("1. the composer says the agent is working"))
    await typeAndSend(msg(1))
    await until(queuedEverywhere(msg(1)), at("1. the message shows as queued"))
    check(at("1. the message shows as queued above the composer"), true)
    check(at("1. the agent has received nothing"), attempts(msg(1)) === 0)
    // The session's state comes from the seat list, polled every few seconds: let it catch up.
    await until(`!!document.querySelector('[title="Working"]')`, at("1. the session says it is working"), 100)
    await shot(`queued-${width}`)

    // 2. Another window to the front (the chat view unmounts), then back: still queued.
    await toFront(scratch, at("2."))
    check(at("2. with another window in front the chat view is unmounted"), await ev(chatGone))
    await toFront(chat, at("2. back to chat"))
    await until(queuedEverywhere(msg(1)), at("2. after another window was in front, the message is still queued"), 30)
    check(at("2. after another window was in front, the message is still shown as queued"), true)

    // 3. Another window in front, the run ends there: sent once, then in the thread.
    await toFront(scratch, at("3."))
    host.endRun()
    await sentOnce(msg(1), at("3. run ended while chat was not in front"))
    await toFront(chat, at("3. back to chat"))
    await until(`${inThread(msg(1))} && ${queuedNowhere(msg(1))}`, at("3. the message is in the thread and no longer queued"))
    check(at("3. back in chat the message is in the thread and no longer queued"), true)

    // 4. Queue, reload while the agent works: still queued after the reload, then sent once.
    await until(`!(${working})`, at("4. the agent is free"))
    await startWorking()
    await until(working, at("4. the agent is working"))
    await typeAndSend(msg(4))
    await until(queuedEverywhere(msg(4)), at("4. queued before the reload"))
    await reload()
    await until(chatShown, at("4. the chat window is in front after the reload"))
    await until(queuedEverywhere(msg(4)), at("4. after the reload, the message is still queued"), 30)
    check(at("4. after a reload the message is still shown as queued"), attempts(msg(4)) === 0)
    host.endRun()
    await sentOnce(msg(4), at("4. run ended after a reload"))
    await until(`${inThread(msg(4))} && ${queuedNowhere(msg(4))}`, at("4. in the thread, no longer queued"))
    check(at("4. the message is in the thread and no longer queued"), true)

    // 5. Queue, another window in front, reload, the run ends without the chat window: the overlay sends it.
    await until(`!(${working})`, at("5. the agent is free"))
    await startWorking()
    await until(working, at("5. the agent is working"))
    await typeAndSend(msg(5))
    await until(queuedEverywhere(msg(5)), at("5. queued before the reload"))
    await toFront(scratch, at("5."))
    await reload()
    await sleep(1000)
    check(at("5. after the reload the chat view is not drawn"), await ev(chatGone))
    check(at("5. nothing sent while the agent works"), attempts(msg(5)) === 0)
    host.endRun()
    await sentOnce(msg(5), at("5. run ended after a reload with no chat view"))
    check(at("5. the chat view was never drawn"), await ev(chatGone))
    await toFront(chat, at("5. back to chat"))
    await until(`${inThread(msg(5))} && ${queuedNowhere(msg(5))}`, at("5. in the thread, no longer queued"))
    check(at("5. the message is in the thread and no longer queued"), true)

    // 6. Queue, close the chat window, the run ends: sent once.
    await until(`!(${working})`, at("6. the agent is free"))
    await startWorking()
    await until(working, at("6. the agent is working"))
    await typeAndSend(msg(6))
    await until(queuedEverywhere(msg(6)), at("6. queued before closing"))
    await act({ type: "close", id: chat.id })
    await until(chatGone, at("6. the chat window is closed"))
    check(at("6. the chat window is closed with the message queued"), attempts(msg(6)) === 0)
    host.endRun()
    await sentOnce(msg(6), at("6. run ended after the chat window closed"))
    chat = await openChat()
    await toFront(chat, at("6. chat opened again"))
    await until(`${inThread(msg(6))} && ${queuedNowhere(msg(6))}`, at("6. in the thread, no longer queued"))
    check(at("6. the message is in the thread and no longer queued"), true)

    // 7. Two chat windows on one session show the same queue.
    await until(`!(${working})`, at("7. the agent is free"))
    await startWorking()
    await until(working, at("7. the agent is working"))
    const twin = (await act({ type: "open", view: "chat", key: host.SESSION, args: { session: host.SESSION } })).window
    check(at("7. a second chat window opens on the same session"), twin.id !== chat.id)
    await toFront(chat, at("7. first chat window"))
    await typeAndSend(msg(7))
    await until(queuedEverywhere(msg(7)), at("7. queued in the first chat window"))
    await toFront(twin, at("7. second chat window"))
    await until(`${chatShown} && ${queuedEverywhere(msg(7))}`, at("7. the second chat window shows the same queue"), 30)
    check(at(`7. the second chat window shows the same queue (${await ev(`${composers}.length`)} composer drawn)`), true)
    await shot(`two-windows-${width}`)
    host.endRun()
    await sentOnce(msg(7), at("7. run ended with two chat windows"))
    await until(`${inThread(msg(7))} && ${queuedNowhere(msg(7))}`, at("7. in the thread, no longer queued"))
    await act({ type: "close", id: twin.id })
    await toFront(chat, at("7. done"))

    // 8. Two tabs of the app (one browser, so one local storage): the queue goes once, from one tab.
    const a8 = msg("8a"),
      b8 = msg("8b")
    await until(`!(${working})`, at("8. the agent is free"))
    await startWorking()
    await until(working, at("8. the agent is working"))
    await typeAndSend(a8)
    await until(queuedEverywhere(a8), at("8. queued in tab A"))
    tabB = await openTab(cdp, "about:blank")
    await tabB.send("Page.enable")
    await viewport(width, tabB)
    await tabB.send("Page.navigate", { url: base })
    await untilOn(tabB, draws, at("8. tab B draws"))
    await untilOn(tabB, `${chatShown} && ${queuedEverywhere(a8)}`, at("8. tab B shows the message queued in tab A"))
    check(at("8. tab B loads and shows the message queued in tab A"), attempts(a8) === 0)
    await typeAndSend(b8)
    await until(queuedEverywhere(b8), at("8. a second message queued in tab A"))
    await untilOn(tabB, queuedEverywhere(b8), at("8. tab B shows the second message queued in tab A"), 30)
    check(at("8. tab B shows a second message queued in tab A while it is open"), attempts(b8) === 0)
    await shot(`two-tabs-b-${width}`, tabB)
    // The run ends: each goes once (the first, then the second when the first's run ends).
    host.endRun()
    await sentOnce(a8, at("8. run ended with two tabs, first message"))
    await sentOnce(b8, at("8. run ended with two tabs, second message"))
    await tabB.close()
    tabB = undefined
    for (const n of [1, 2]) {
      await until(`!(${working})`, at(`8. the agent is free before run ${n} after tab B closed`))
      host.startRun()
      await sleep(500)
      host.endRun()
      await sleep(SETTLE_MS)
    }
    check(
      at(`8. after tab B closed and two more runs, each message was sent exactly once in all (${attempts(a8)} and ${attempts(b8)} submits)`),
      sentCount(a8) === 1 && attempts(a8) === 1 && sentCount(b8) === 1 && attempts(b8) === 1,
    )
    await until(`${queuedNowhere(a8)} && ${queuedNowhere(b8)}`, at("8. tab A no longer shows them as queued"), 20)
    check(at("8. tab A no longer shows either message as queued"), true)
    await shot(`two-tabs-a-${width}`)
  }

  check("the fake seat host was only reached with the token", host.unauthorized() === 0)
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks, turns: host.turns, refused: host.refused }, null, 2))
  console.log(`chat queue: ${checks.length} checks pass`)
} catch (err) {
  writeFileSync(join(out, "report.json"), JSON.stringify({ checks, turns: host?.turns, refused: host?.refused, error: String(err?.stack ?? err), appLog: appLog.slice(-4000) }, null, 2))
  try {
    if (page) {
      const r = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, "failure.png"), Buffer.from(r.data, "base64"))
    }
    if (tabB) {
      const r = await tabB.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, "failure-tab-b.png"), Buffer.from(r.data, "base64"))
    }
  } catch {}
  throw err
} finally {
  await tabB?.close()
  page?.close()
  browser?.kill()
  app?.kill()
  host?.close()
  await sleep(200)
  rmSync(temp, { recursive: true, force: true })
}
