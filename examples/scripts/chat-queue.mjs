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
//
// Checks 9 to 13 are the composer's states (Part 1 of the composer and queue states handoff): busy
// from a send's acceptance (the host answers 202 before its run's first event), the line that says
// why queued messages wait (four cases), Edit, one draft shared by two chat windows, and the chips
// from the keyboard. Light screenshots apply the gallery's light audit palette to the page.
//
// Checks 15 to 17 are the busy wire (Part 2): a run that ends at the reply while background work
// goes on (the composer is free; the background line counts the tasks), a turn the agent starts
// by itself (its own run, no owner message, "Started by"), and Send now where the host offers it
// (capabilities.steer; delivery "now" into the running run, drawn from its chat.steer activity).
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { paletteCSS } from "../../packages/theme/src/palette.ts"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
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

/** The gallery's light audit palette (web/src/gallery/Gallery.tsx, LIGHT_FIXTURE), for the light screenshots. */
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
  /**
   * How the host takes a turn. `gapMs`: it answers 202 at once and the run's first event follows
   * this long after (busy from acceptance); with `hold` the agent then works until endRun.
   * `unreachable`: the connection drops, as a seat host that is down does (the app answers 502).
   * `steer`: the conversation takes a message into the running run (capabilities.steer, delivery
   * "now"); `steerRefused`: it says so but then refuses it (409 steer_unsupported).
   */
  const mode = { gapMs: 0, hold: false, unreachable: false, steer: false, steerRefused: false }
  /** A run the host is working on that it has not told the page about (the page thinks it free). */
  let hidden = null
  /** Runs whose run.start has gone out. */
  const begun = new Set()
  const publish = (events) => {
    for (const e of events) {
      const ev = { v: "chatstream/1", time: new Date().toISOString(), ...e, seq: conv.log.length + 1 }
      conv.log.push(ev)
      if (ev.verb === "run.start") {
        conv.activeRun = ev.run_id
        begun.add(ev.run_id)
      }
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
        capabilities: { deltas: true, steer: mode.steer },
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
      const turn = { text: body.text, request_id: body.request_id, delivery: body.delivery ?? "queue", at: Date.now() }
      if (mode.unreachable) {
        refused.push({ ...turn, code: "unreachable" })
        req.socket.destroy()
        return
      }
      if (conv.holder && conv.holder !== body.attachment) {
        refused.push({ ...turn, code: "lease_required" })
        return send(res, 403, { code: "lease_required", message: "another attachment holds the input" })
      }
      if (conv.activeRun && body.delivery === "now") {
        if (!mode.steer || mode.steerRefused) {
          refused.push({ ...turn, code: "steer_unsupported" })
          return send(res, 409, { code: "steer_unsupported", message: "this conversation cannot take a message now" })
        }
        // Send now: into the running run, which goes on; the message comes as a chat.steer activity.
        const run = conv.activeRun
        turns.push({ ...turn, run })
        publish([{ verb: "activity", kind: "chat.steer", run_id: run, value: { text: body.text, attachment: body.attachment, request_id: body.request_id } }])
        return send(res, 202, { run_id: run, cursor: conv.log.length })
      }
      if (conv.activeRun) {
        refused.push({ ...turn, code: "run_active" })
        return send(res, 409, { code: "run_active", message: "a run is going" })
      }
      turns.push(turn)
      if (!conv.holder) lease(body.attachment)
      const run = id("run-")
      if (mode.gapMs) {
        // Busy from acceptance: the 202 goes now, the run's first event a moment later.
        conv.activeRun = run
        send(res, 202, { run_id: run, cursor: conv.log.length })
        setTimeout(() => {
          publish([
            { verb: "run.start", run_id: run },
            { verb: "message.start", run_id: run, role: "user", message_id: `${run}-u`, meta: { request_id: body.request_id } },
            { verb: "part.start", run_id: run, part_id: `${run}-u1`, kind: "text" },
            { verb: "part.end", run_id: run, part_id: `${run}-u1`, final: { text: body.text } },
            { verb: "message.end", run_id: run, message_id: `${run}-u` },
          ])
          if (mode.hold)
            publish([
              { verb: "message.start", run_id: run, role: "assistant", message_id: `${run}-a` },
              { verb: "part.start", run_id: run, part_id: `${run}-p`, kind: "text" },
              { verb: "part.delta", run_id: run, part_id: `${run}-p`, text: "Working on it" },
            ])
          else setTimeout(() => publish(says(run, `Noted (${turns.length}).`)), 150)
        }, mode.gapMs)
        return
      }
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
    /**
     * The agent takes a turn by itself (a background command reported back): a run with no
     * owner message, whose run.start says who started it and why. It works until endRun.
     */
    agentRun(cause) {
      assert(!conv.activeRun, "fake host: a run is already going")
      const run = id("run-agent-")
      publish([
        {
          verb: "run.start",
          run_id: run,
          meta: { origin: "runner", started_by: "agent", auto: "The agent went on by itself after a background task.", ...(cause ? { cause } : {}) },
        },
        { verb: "message.start", run_id: run, role: "assistant", message_id: `${run}-a` },
        { verb: "part.start", run_id: run, part_id: `${run}-p`, kind: "text", message_id: `${run}-a` },
        { verb: "part.delta", run_id: run, part_id: `${run}-p`, text: "The build finished; reading its output" },
      ])
      return run
    },
    /** What the agent runs in the background now (agent.background: the latest replaces the rest). */
    background(tasks) {
      publish([{ verb: "activity", kind: "agent.background", value: { tasks } }])
    },
    /** The run going now, or null. */
    activeRun: () => conv.activeRun,
    /** Whether the stream ever said this run was stopped. */
    aborted: (run) => conv.log.some((e) => e.verb === "run.abort" && e.run_id === run),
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
    mode,
    /** The run going now has sent its run.start (so endRun may follow). */
    begun: () => conv.activeRun !== null && begun.has(conv.activeRun),
    /** Another window, not this page, takes the input. */
    holdElsewhere() {
      const other = id("att-elsewhere-")
      conv.attachments.set(other, { role: "controller", stream: "deltas" })
      lease(other)
    },
    /** The other window lets go of the input. */
    releaseElsewhere() {
      const was = conv.holder
      conv.holder = null
      publish([{ verb: "activity", run_id: "", kind: "chat.lease", value: { state: "released", attachment: was } }])
    },
    /** The host goes on working on a run the page never heard of: it thinks the agent free. */
    startHiddenRun() {
      assert(!conv.activeRun, "fake host: a run is already going")
      hidden = id("run-hidden-")
      conv.activeRun = hidden
    },
    /** That run ends, and only its end is told. */
    endHiddenRun() {
      assert(hidden && conv.activeRun === hidden, "fake host: no hidden run")
      publish([{ verb: "run.finish", run_id: hidden, reason: "stop" }])
      hidden = null
    },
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

  // Headless Chrome says it has no pointer that hovers; a desk is used with a mouse, so it is given one
  // (hover reveals on the chips are checked as a person with a mouse sees them).
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(temp, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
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
  const queuedLists = `${composers}.map(t=>{const box=t.closest('form')?.parentElement; return [...(box?.querySelectorAll('[data-slot="composer-queue"] [data-slot="queued-message"]')??[])].map(c=>c.textContent.trim())})`
  const queuedEverywhere = (text) => `(()=>{const q=${queuedLists}; return q.length>0 && q.every(l=>l.includes(${JSON.stringify(text)}))})()`
  const queuedNowhere = (text) => `(()=>${queuedLists}.every(l=>!l.includes(${JSON.stringify(text)})))()`
  const inThread = (text) => `[...document.querySelectorAll('[data-slot="conversation-content"]')].filter(${visible}).some(c=>c.textContent.includes(${JSON.stringify(text)}))`
  const sentCount = (text) => host.turns.filter((t) => t.text === text).length
  const attempts = (text) => sentCount(text) + host.refused.filter((t) => t.text === text).length
  /** The fake host receives the text, then nothing more for a while: exactly once. */
  const sentOnce = async (text, label, refusedBefore = 0) => {
    await waitHost(() => sentCount(text) > 0, `${label}: the queued message reaches the agent`)
    await sleep(SETTLE_MS)
    check(
      `${label}: the agent receives the queued message exactly once (${attempts(text)} submit${refusedBefore ? `, ${refusedBefore} of them refused before` : ""})`,
      sentCount(text) === 1 && attempts(text) === 1 + refusedBefore,
    )
  }


  // The composer's states (checks 9 to 13).
  const reasonIs = (text) => `[...document.querySelectorAll('[data-slot="composer-queue-reason"]')].filter(${visible}).some(r=>r.textContent.trim()===${JSON.stringify(text)})`
  const queueButton = (label) => `[...document.querySelectorAll('[data-slot="composer-queue"] button')].filter(${visible}).some(b=>b.textContent.trim()===${JSON.stringify(label)})`
  const hasRetry = queueButton("Retry")
  const hasTakeOver = queueButton("Take over")
  const key = (k) =>
    ({
      Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
      Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
      Delete: { key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 },
      Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
      Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
      a: { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, commands: ["selectAll"] },
    })[k]
  /** A key, as a person presses it (modifiers: 2 Ctrl, 8 Shift). */
  const pressKey = async (k, modifiers = 0, tab = page) => {
    const { text, commands, ...rest } = key(k)
    await tab.send("Input.dispatchKeyEvent", { type: "keyDown", modifiers, ...rest, ...(text && !modifiers ? { text } : {}), ...(commands && modifiers ? { commands } : {}) })
    await tab.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers, ...rest })
    await sleep(120)
  }
  /** Put the caret in a composer: a click where it is on top, else focus (a floating window may cover it). */
  const focusComposer = async (n = 0) => {
    const box = await ev(`(()=>{const t=${composers}[${n}]; t.focus(); const r=t.getBoundingClientRect(); const x=r.x+Math.min(40,r.width/2), y=r.y+r.height/2; return document.elementFromPoint(x,y)===t ? {x,y} : null})()`)
    if (box) for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
    await ev(`(()=>{const t=${composers}[${n}]; if (document.activeElement!==t) t.focus(); return true})()`)
  }
  const typeOnly = async (text, n = 0) => {
    await focusComposer(n)
    await page.send("Input.insertText", { text })
    await sleep(150)
  }
  /** Messages typed and sent with Enter one after another, with no pause between them. */
  const burst = async (texts) => {
    await focusComposer()
    for (const text of texts) {
      await page.send("Input.insertText", { text })
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" })
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 })
    }
    await sleep(200)
  }
  const clearComposer = async () => {
    await focusComposer()
    await pressKey("a", 2)
    await pressKey("Backspace")
    await until(`${composers}.every(t=>t.value==='')`, "the composer is cleared", 20)
  }
  const clickAt = async (find) => {
    const box = await ev(`(()=>{const el=${find}; if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
    assert(box, `nothing to click: ${find}`)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box })
    await sleep(150)
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 })
    await sleep(150)
  }
  const clickRetry = () => clickAt(`[...document.querySelectorAll('[data-slot="composer-queue"] button')].find(b=>b.textContent.trim()==='Retry')`)
  const chipOf = (text) => `[...document.querySelectorAll('[data-slot="queued-message"]')].filter(${visible}).find(c=>c.textContent.trim()===${JSON.stringify(text)})`
  /** A chip's action with the pointer: its icon button after hovering the chip, or its menu in a narrow composer. */
  const chipAction = async (text, action, hoverShot) => {
    // (hoverShot: also photograph the chip with its actions out, dark and light.)
    const menu = await ev(`getComputedStyle(${chipOf(text)}.querySelector('[data-slot="queued-message-menu"]')).display!=='none'`)
    if (menu) {
      await clickAt(`${chipOf(text)}.querySelector('[data-slot="queued-message-menu"] button')`)
      await until(`!!document.querySelector('[data-slot="dropdown-menu-content"]')`, "the chip's menu opens", 20)
      await clickAt(`[...document.querySelectorAll('[data-slot="dropdown-menu-content"] [role="menuitem"]')].find(i=>i.textContent.trim()===${JSON.stringify(action)})`)
    } else {
      // Hover the chip first: its actions come out, then the pointer moves onto the one wanted.
      const chipBox = await ev(`(()=>{const r=${chipOf(text)}.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
      await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...chipBox })
      await until(`getComputedStyle(${chipOf(text)}.querySelector('[data-chip-actions]')).display!=='none'`, "hovering a chip shows its actions", 20)
      if (hoverShot) {
        await sleep(300)
        await shot(`${hoverShot}-dark`)
        await inLight(() => shot(`${hoverShot}-light`))
      }
      await clickAt(`${chipOf(text)}.querySelector('[data-chip-actions] button[aria-label^=${JSON.stringify(action)}]')`)
    }
  }
  /** Run `fn` with the gallery's light audit palette applied to the page's root, as the app applies a palette. */
  const inLight = async (fn) => {
    const vars = paletteCSS(LIGHT_AUDIT)
    const saved = await ev(`(()=>{const r=document.documentElement; const s={style:r.getAttribute('style'), cls:r.className, palette:r.dataset.palette??null}
      for (const [n,v] of Object.entries(${JSON.stringify(vars)})) r.style.setProperty(n,v)
      r.dataset.palette='audit-light'; r.classList.remove('dark'); r.style.colorScheme='light'; return s})()`)
    await sleep(250)
    try {
      await fn()
    } finally {
      const restore = `(()=>{const r=document.documentElement; const s=${JSON.stringify(saved)}; r.setAttribute('style', s.style ?? ''); r.className=s.cls; if (s.palette) r.dataset.palette=s.palette; return true})()`
      await ev(restore)
      await sleep(150)
    }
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

    // 9. Busy from acceptance: the host answers 202 before its run's first event. A second Enter at
    // once, and a third in the gap after the 202, both queue; neither reaches the host or is refused.
    const a9 = [msg("9a"), msg("9b"), msg("9c")]
    await until(`!(${working})`, at("9. the agent is free"))
    host.mode.gapMs = 1200
    host.mode.hold = true
    await burst([a9[0], a9[1]])
    await waitHost(() => sentCount(a9[0]) === 1, at("9. the first message is accepted"))
    check(at("9. the host answered 202 before the run's first event"), !host.begun())
    await typeAndSend(a9[2])
    check(at("9. still in the gap after the 202"), !host.begun())
    await until(`${queuedEverywhere(a9[1])} && ${queuedEverywhere(a9[2])}`, at("9. the second and third show as queued"), 30)
    check(at("9. a second Enter at once and a third in the gap are queued, not sent"), attempts(a9[1]) === 0 && attempts(a9[2]) === 0)
    check(at("9. no run-is-active error"), !(await ev(`/a run is (active|going)/i.test(document.body.innerText)`)))
    await until(working, at("9. the composer says the agent is working before the run's first event"), 5)
    check(at("9. the placeholder says Enter queues"), await ev(`${composers}.every(t=>t.placeholder===${JSON.stringify("Queue agent is working. Enter queues your message.")})`))
    await until(`${reasonIs("Queued. Goes when Queue agent finishes.")}`, at("9. the waiting line"), 20)
    check(at("9. waiting: the line reads 'Queued. Goes when Queue agent finishes.' and offers no Retry"), !(await ev(hasRetry)))
    await shot(`b-waiting-${width}-dark`)
    await inLight(() => shot(`b-waiting-${width}-light`))
    await waitHost(() => host.begun(), at("9. the first run starts"))
    host.endRun()
    await sentOnce(a9[1], at("9. the first run ends: the second message"))
    await waitHost(() => host.begun(), at("9. the second run starts"))
    host.endRun()
    await sentOnce(a9[2], at("9. the second run ends: the third message"))
    await waitHost(() => host.begun(), at("9. the third run starts"))
    host.endRun()
    check(at("9. none of the three was ever refused"), a9.every((t) => !host.refused.some((r) => r.text === t)))
    host.mode.gapMs = 0
    host.mode.hold = false

    // 10. Why a message is not sent: three refusals, each with its line and Retry.
    const refusedOnce = (text, code) => host.refused.filter((r) => r.text === text && r.code === code).length === 1
    // Another window has the input.
    await until(`!(${working})`, at("10. the agent is free"))
    host.holdElsewhere()
    const e10 = msg("10 elsewhere")
    await typeAndSend(e10)
    await until(reasonIs("Not sent. Another window has the input."), at("10. elsewhere: the line"), 30)
    check(at("10. another window has the input: 'Not sent. Another window has the input.' with Take over, not Retry"), (await ev(hasTakeOver)) && !(await ev(hasRetry)) && refusedOnce(e10, "lease_required") && sentCount(e10) === 0)
    await shot(`b-refused-${width}-dark`)
    await inLight(() => shot(`b-refused-${width}-light`))
    // Take over in the reason line takes the input from the other window; then the queue sends.
    await clickAt(`[...document.querySelectorAll('[data-slot="composer-queue"] button')].find(b=>b.textContent.trim()==='Take over')`)
    await sentOnce(e10, at("10. elsewhere: Take over, then the queue sends"), 1)
    await until(`${queuedNowhere(e10)} && !document.querySelector('[data-slot="composer-queue-reason"]')`, at("10. elsewhere: nothing held after"), 30)
    // The host is still finishing a run the page thought was over: it goes by itself at the run's end.
    await until(`!(${working})`, at("10. busy: the agent is free"))
    host.startHiddenRun()
    const b10 = msg("10 busy")
    await typeAndSend(b10)
    await until(reasonIs("Not sent yet. Queue agent is still finishing."), at("10. busy: the line"), 30)
    check(at("10. host busy: 'Not sent yet. Queue agent is still finishing.' with Retry"), (await ev(hasRetry)) && refusedOnce(b10, "run_active") && sentCount(b10) === 0)
    check(at("10. host busy: the host's words are not shown in the thread"), !(await ev(`/a run is (active|going)/i.test(document.body.innerText)`)))
    await shot(`b-busy-${width}-dark`)
    host.endHiddenRun()
    await sentOnce(b10, at("10. busy: sent by itself when the run ends"), 1)
    await until(queuedNowhere(b10), at("10. busy: no longer queued"), 30)
    // The seat host is not answering.
    await until(`!(${working})`, at("10. unreachable: the agent is free"))
    host.mode.unreachable = true
    const u10 = msg("10 unreachable")
    await typeAndSend(u10)
    await until(reasonIs("Not sent. The seat host is not answering."), at("10. unreachable: the line"), 50)
    check(at("10. unreachable: 'Not sent. The seat host is not answering.' with Retry"), (await ev(hasRetry)) && sentCount(u10) === 0)
    await shot(`b-unreachable-${width}-dark`)
    host.mode.unreachable = false
    await clickRetry()
    await sentOnce(u10, at("10. unreachable: Retry once the host answers"), 1)
    await until(queuedNowhere(u10), at("10. unreachable: no longer queued"), 30)

    // 11. Edit: out of the queue and into the composer, nothing sent.
    await until(`!(${working})`, at("11. the agent is free"))
    await startWorking()
    await until(working, at("11. the agent is working"))
    const c11 = msg("11 edit me")
    await typeAndSend(c11)
    await until(queuedEverywhere(c11), at("11. queued"))
    await chipAction(c11, "Edit", `e-actions-hover-${width}`)
    await until(`${queuedNowhere(c11)} && ${composers}[0].value===${JSON.stringify(c11)}`, at("11. edit with an empty composer"), 30)
    await until(`(()=>{const t=${composers}[0]; return t.selectionStart===t.value.length && document.activeElement===t})()`, at(`11. the caret is at the end of the focused composer: ${await ev(`(()=>{const t=${composers}[0]; return JSON.stringify({focused: document.activeElement===t, active: document.activeElement?.outerHTML.slice(0,120), start: t.selectionStart, length: t.value.length})})()`)}`), 20)
    check(at("11. Edit with an empty composer: the chip is gone, the composer holds its exact text, caret at the end"), attempts(c11) === 0)
    await clearComposer()
    const d11 = msg("11 queued before a draft")
    await typeAndSend(d11)
    await until(queuedEverywhere(d11), at("11. queued again"))
    await typeOnly("a draft in progress")
    await chipAction(d11, "Edit")
    const both = `${d11}\n\na draft in progress`
    await until(`${queuedNowhere(d11)} && ${composers}[0].value===${JSON.stringify(both)}`, at("11. edit with a draft"), 30)
    check(at("11. Edit with a draft: the queued text, a blank line, then the draft; nothing sent"), attempts(d11) === 0)
    await clearComposer()
    host.endRun()
    await sleep(SETTLE_MS)
    check(at("11. nothing edited was ever sent"), attempts(c11) === 0 && attempts(d11) === 0)

    // 12. Two chat windows on one session: one draft as it is typed; a send from one empties the other.
    await until(`!(${working})`, at("12. the agent is free"))
    const twin12 = (await act({ type: "open", view: "chat", key: host.SESSION, args: { session: host.SESSION } })).window
    await act({ type: "float", id: twin12.id })
    let together = false
    for (let i = 0; i < 30 && !together; i++) {
      together = await ev(`${composers}.length===2`)
      if (!together) await sleep(100)
    }
    const d12 = msg("12 typed in one window")
    if (together) {
      // Both drawn at once (a floating window over the tiled one): the other follows as it is typed.
      await typeOnly(d12, 1)
      await until(`${composers}.every(t=>t.value===${JSON.stringify(d12)})`, at("12. the other window shows the draft"), 20)
      check(at("12. two chat windows drawn at once: typing in one shows the same draft in the other"), true)
      await shot(`d-two-windows-${width}-dark`)
      await pressKey("Enter")
      await sentOnce(d12, at("12. sent from one window"))
      await until(`${composers}.length===2 && ${composers}.every(t=>t.value==='')`, at("12. both empty after the send"), 20)
      check(at("12. after sending from one window, the other is empty"), true)
    } else {
      // A narrow desk draws one window at a time: type in one, look at the other, send from it.
      await typeOnly(d12)
      await toFront(chat, at("12. the other chat window"))
      await until(`${composers}[0].value===${JSON.stringify(d12)}`, at("12. the other window shows the draft"), 20)
      check(at("12. narrow desk (one window drawn at a time): the other chat window shows the same draft"), true)
      await focusComposer()
      await pressKey("Enter")
      await sentOnce(d12, at("12. sent from the other window"))
      await toFront(twin12, at("12. back to the first window"))
      await until(`${composers}[0].value===''`, at("12. the first window is empty after the send"), 20)
      check(at("12. after sending from one window, the other is empty"), true)
    }
    await act({ type: "close", id: twin12.id })
    await toFront(chat, at("12. done"))
    // And in a second tab of the app, drawn at the same time: the draft follows it live.
    tabB = await openTab(cdp, "about:blank")
    await tabB.send("Page.enable")
    await viewport(width, tabB)
    await tabB.send("Page.navigate", { url: base })
    await untilOn(tabB, `${draws} && ${chatShown}`, at("12. tab B draws the chat"))
    const t12 = msg("12 typed in tab A")
    await typeOnly(t12)
    await untilOn(tabB, `${composers}[0]?.value===${JSON.stringify(t12)}`, at("12. tab B shows tab A's draft"), 30)
    check(at("12. typing in tab A shows the same draft in tab B"), true)
    await pressKey("Enter")
    await sentOnce(t12, at("12. sent from tab A"))
    await untilOn(tabB, `${composers}[0]?.value===''`, at("12. tab B is empty after tab A sent"), 30)
    check(at("12. after sending from tab A, tab B is empty"), true)
    await tabB.close()
    tabB = undefined

    // 13. Keyboard only: reach a chip, remove it, reach another, edit it. Chip actions by focus, or a menu at 390.
    await until(`!(${working})`, at("13. the agent is free"))
    await startWorking()
    await until(working, at("13. the agent is working"))
    const k13 = [msg("13 first, kept to edit"), `${msg("13 second")}: a long message whose whole text is only in its tooltip, because the chip shows one truncated line`]
    for (const t of k13) await typeAndSend(t)
    await until(`${queuedEverywhere(k13[0])} && ${queuedEverywhere(k13[1])}`, at("13. two queued"))
    const narrow = width < 600
    // No hover anywhere: the pointer is parked away from the composer.
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 })
    const actionsShown = `getComputedStyle(document.querySelector('[data-chip-actions]')).display!=='none'`
    const menuShown = `(()=>{const m=document.querySelector('[data-slot="queued-message-menu"]'); return getComputedStyle(m).display!=='none' && m.getBoundingClientRect().width>0})()`
    if (narrow) check(at("13. narrow: the chip actions are one menu, shown without hover; the icon buttons are not drawn"), (await ev(menuShown)) && !(await ev(`getComputedStyle(document.querySelector('[data-chip-actions]')).display!=='none'`)))
    else check(at("13. wide: the chip actions are hidden until hover or focus, and there is no menu"), !(await ev(actionsShown)) && !(await ev(menuShown)))
    await ev(`${composers}[0].focus()`)
    const onChip = (text) => `document.activeElement?.getAttribute('aria-label')===${JSON.stringify(`Queued message: ${text}`)}`
    let presses = 0
    while (!(await ev(onChip(k13[1])))) {
      assert(++presses <= 4, at("13. Shift+Tab from the message reaches the last chip within four keys"))
      await pressKey("Tab", 8)
    }
    check(at(`13. from the message, Shift+Tab reaches the last chip (${presses} keys)`), true)
    await until(`[...document.querySelectorAll('[data-slot="tooltip-content"]')].some(t=>t.textContent.includes(${JSON.stringify(k13[1])}))`, at("13. focus on a chip shows its whole text"), 20)
    check(at("13. a focused chip's tooltip holds its whole text"), true)
    if (!narrow) {
      await until(`getComputedStyle(document.querySelectorAll('[data-chip-actions]')[1]).display!=='none' && getComputedStyle(document.querySelectorAll('[data-chip-actions]')[0]).display==='none'`, at("13. wide: focus shows the chip's actions"), 20)
      check(at("13. wide: focus on the chip shows its own actions (not the other chip's), with no hover"), true)
      await pressKey("Tab")
      check(at("13. wide: Tab from the chip reaches its Edit button"), await ev(`document.activeElement?.getAttribute('aria-label')==='Edit queued message'`))
      await pressKey("Tab", 8)
      await shot(`e-actions-focus-${width}-dark`)
      await inLight(() => shot(`e-actions-focus-${width}-light`))
    } else {
      // The menu from the keyboard: Tab to its trigger, Enter opens it.
      await pressKey("Tab")
      check(at("13. narrow: Tab from the chip reaches its menu"), await ev(`document.activeElement?.getAttribute('aria-label')==='Queued message actions'`))
      await pressKey("Enter")
      await until(`[...document.querySelectorAll('[data-slot="dropdown-menu-content"] [role="menuitem"]')].map(i=>i.textContent.trim()).join('|')==='Edit|Remove'`, at("13. narrow: the menu holds Edit and Remove"), 20)
      check(at("13. narrow: the chip's menu opens from the keyboard with Edit and Remove"), true)
      await shot(`e-menu-open-${width}-dark`)
      await inLight(() => shot(`e-menu-open-${width}-light`))
      await pressKey("Escape")
      await until(`!document.querySelector('[data-slot="dropdown-menu-content"]')`, at("13. narrow: the menu closes"), 20)
      if (!(await ev(onChip(k13[1])))) await pressKey("Tab", 8)
    }
    check(at("13. back on the last chip"), await ev(onChip(k13[1])))
    await pressKey("Delete")
    await until(queuedNowhere(k13[1]), at("13. Delete removes the focused chip"), 20)
    await until(onChip(k13[0]), at("13. focus moves to the remaining chip"), 20)
    check(at("13. Delete removed the focused chip and focus moved to the other"), attempts(k13[1]) === 0)
    await pressKey("Enter")
    await until(`${queuedNowhere(k13[0])} && ${composers}[0].value===${JSON.stringify(k13[0])} && document.activeElement===${composers}[0]`, at("13. Enter on a chip opens Edit"), 20)
    check(at("13. Enter on the other chip put it in the composer, focused"), attempts(k13[0]) === 0)
    await clearComposer()
    host.endRun()

    // 14. Nothing moves when a chip's actions come out: with three chips, hovering and focusing each
    // in turn leaves every chip's box and the reason line's box as they were. At 390 the menu path works.
    await until(`!(${working})`, at("14. the agent is free"))
    await startWorking()
    await until(working, at("14. the agent is working"))
    const s14 = [msg("14 one"), `${msg("14 two")}: long enough that the chip truncates it to one line`, "ok"]
    for (const t of s14) await typeAndSend(t)
    await until(s14.map(queuedEverywhere).join(" && "), at("14. three queued"))
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 })
    await sleep(200)
    const boxes = `(()=>{const r=(el)=>{const b=el.getBoundingClientRect(); return [b.x,b.y,b.width,b.height].map(v=>Math.round(v*10)/10)}; return JSON.stringify({chips:[...document.querySelectorAll('[data-slot="queued-message"]')].filter(${visible}).map(r), reason:r([...document.querySelectorAll('[data-slot="composer-queue-reason"]')].find(${visible}))})})()`
    const atRest = await ev(boxes)
    const badgeOf = (n) => `[...document.querySelectorAll('[data-slot="queued-message"]')].filter(${visible})[${n}].querySelector('[role="button"]')`
    const overlayOf = (n) => `[...document.querySelectorAll('[data-slot="queued-message"]')].filter(${visible})[${n}].querySelector('[data-chip-actions]')`
    // The actions sit on the chip: inside its box, covering the tail of the text, never the clock.
    const onChipSurface = (n) => `(()=>{const c=${badgeOf(n)}.getBoundingClientRect(), o=${overlayOf(n)}.getBoundingClientRect(), k=${badgeOf(n)}.querySelector('svg').getBoundingClientRect(); return o.width>0 && o.left>=c.left-0.5 && o.right<=c.right+0.5 && o.top>=c.top-0.5 && o.bottom<=c.bottom+0.5 && k.right<=o.left})()`
    const shown = (n) => `getComputedStyle(${overlayOf(n)}).display!=='none'`
    const moves = []
    for (let n = 0; n < s14.length; n++) {
      if (!narrow) {
        const box = await ev(`(()=>{const b=${badgeOf(n)}.getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}})()`)
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box })
        await until(shown(n), at(`14. hovering chip ${n + 1} shows its actions`), 20)
        if (!(await ev(onChipSurface(n)))) moves.push(`chip ${n + 1} on hover: the actions are not on the chip's surface`)
        const hovered = await ev(boxes)
        if (hovered !== atRest) moves.push(`chip ${n + 1} on hover: ${hovered} vs ${atRest}`)
        if (n === 1) {
          await shot(`review-hover-${width}-dark`)
          await inLight(() => shot(`review-hover-${width}-light`))
        }
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 })
        await until(`!(${shown(n)})`, at(`14. moving away hides chip ${n + 1}'s actions`), 20)
        await ev(`${badgeOf(n)}.focus()`)
        await until(shown(n), at(`14. focusing chip ${n + 1} shows its actions`), 20)
        if (!(await ev(onChipSurface(n)))) moves.push(`chip ${n + 1} on focus: the actions are not on the chip's surface`)
        const focused = await ev(boxes)
        if (focused !== atRest) moves.push(`chip ${n + 1} on focus: ${focused} vs ${atRest}`)
        if (n === 1) {
          await shot(`review-focus-${width}-dark`)
          await inLight(() => shot(`review-focus-${width}-light`))
        }
        await ev(`${composers}[0].focus()`)
      } else {
        // Narrow: hovering a chip changes nothing (its menu is always there).
        const box = await ev(`(()=>{const b=${badgeOf(n)}.getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}})()`)
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box })
        await sleep(200)
        const hovered = await ev(boxes)
        if (hovered !== atRest) moves.push(`chip ${n + 1} on hover: ${hovered} vs ${atRest}`)
        if (await ev(shown(n))) moves.push(`chip ${n + 1}: icon buttons drawn in a narrow composer`)
      }
    }
    check(at(`14. hovering and focusing each of three chips moves no chip and not the reason line${moves.length ? `: ${moves.join("; ")}` : ""}`), moves.length === 0)
    if (narrow) {
      // The menu path: open the middle chip's menu with the pointer, see it, remove the chip from it.
      await clickAt(`${chipOf(s14[1])}.querySelector('[data-slot="queued-message-menu"] button')`)
      await until(`!!document.querySelector('[data-slot="dropdown-menu-content"]')`, at("14. the chip's menu opens"), 20)
      await shot(`review-menu-${width}-dark`)
      await inLight(() => shot(`review-menu-${width}-light`))
      await clickAt(`[...document.querySelectorAll('[data-slot="dropdown-menu-content"] [role="menuitem"]')].find(i=>i.textContent.trim()==='Remove')`)
      await until(`${queuedNowhere(s14[1])} && ${queuedEverywhere(s14[0])} && ${queuedEverywhere(s14[2])}`, at("14. Remove from the menu"), 20)
      check(at("14. narrow: the menu still opens on a chip and Remove from it takes out that chip only"), attempts(s14[1]) === 0)
    }
    for (const t of s14) {
      const chip = await ev(`!!${chipOf(t)}`)
      if (chip) await chipAction(t, "Remove")
    }
    await until(s14.map(queuedNowhere).join(" && "), at("14. the chips are removed"), 20)
    host.endRun()

    // 15. Free once the agent has replied: the host ends the run at the reply while background
    // work goes on. The composer is idle, a message posts at once, and the background line counts.
    const bgLine = `[...document.querySelectorAll('[data-slot="composer-background"]')].filter(${visible})`
    await until(`!(${working})`, at("15. the agent is free"))
    check(at("15. before the host says anything of background work there is no background line"), await ev(`${bgLine}.length===0`))
    const f15 = msg("15 start the build")
    await typeAndSend(f15)
    await waitHost(() => sentCount(f15) === 1, at("15. the turn is taken"))
    // While that turn runs, the agent puts two tasks in the background; its reply ends the run.
    host.background([
      { id: "bg-1", label: "Run the build", kind: "shell", state: "running" },
      { id: "bg-2", label: "Watch the deploy log", kind: "monitor", state: "running" },
    ])
    await until(`!(${working}) && ${inThread("Noted (")}`, at("15. the run ended at the reply"), 50)
    await until(`${bgLine}.some(l=>l.textContent.includes('2 background tasks running'))`, at("15. the background line counts two"), 30)
    check(at("15. run ended at the reply with background work live: the placeholder is the idle one"), await ev(`${composers}.every(t=>t.placeholder==='Message Queue agent…')`))
    check(at("15. the background line reads '2 background tasks running', in the composer's waiting slot"), await ev(`${bgLine}.every(l=>l.closest('form')===null && !!l.querySelector('[data-slot="badge-dot"]'))`))
    await sleep(400)
    await shot(`f-background-${width}-dark`)
    await inLight(() => shot(`f-background-${width}-light`))
    // Its labels are a click away.
    await clickAt(`${bgLine}[0].querySelector('button[aria-label="Show the background tasks"]')`)
    await until(`[...document.querySelectorAll('[data-slot="background-tasks"] li')].map(l=>l.textContent).join('|').includes('Run the build') && [...document.querySelectorAll('[data-slot="background-tasks"] li')].length===2`, at("15. the popover lists the tasks"), 20)
    check(at("15. selecting the line lists the two tasks by label"), true)
    await shot(`f-background-labels-${width}-dark`)
    await inLight(() => shot(`f-background-labels-${width}-light`))
    await pressKey("Escape")
    await until(`!document.querySelector('[data-slot="background-tasks"]')`, at("15. the popover closes"), 20)
    const g15 = msg("15 while the build runs")
    const postedBefore = Date.now()
    await typeAndSend(g15)
    await waitHost(() => sentCount(g15) === 1, at("15. the next message posts at once"))
    check(at(`15. with background work live, Send posts at once (${Date.now() - postedBefore} ms, never queued, never refused)`), attempts(g15) === 1 && (await ev(queuedNowhere(g15))))
    await until(`!(${working})`, at("15. the reply ends that run too"), 50)
    host.background([])
    await until(`${bgLine}.length===0`, at("15. zero tasks: the line goes"), 30)
    check(at("15. with zero background tasks the line is absent"), true)

    // 16. A turn the agent takes by itself: its own run, no owner message, and its header says why.
    await until(`!(${working})`, at("16. the agent is free"))
    const cause = 'Background command "Run the build" completed (exit code 0)'
    const agentRunId = host.agentRun(cause)
    const startedRow = `document.querySelector('[data-turn-start]')`
    await until(`!!${startedRow} && ${startedRow}.textContent.includes(${JSON.stringify(`Started by Queue agent: ${cause}`)})`, at("16. the agent-started turn shows who started it"), 50)
    check(at("16. the agent-started turn's header meta reads 'Started by Queue agent: <cause>'"), true)
    check(
      at("16. no owner message comes before it in its run"),
      await ev(`(()=>{const rows=[...document.querySelectorAll('[data-slot="conversation-content"] [data-row]')].filter(${visible}); const at=rows.findIndex(r=>r.hasAttribute('data-turn-start')); return at>0 && rows[at].getAttribute('data-item').startsWith(${JSON.stringify(`${agentRunId}:`)}) && rows[at-1].dataset.row!=='user' && !rows.some(r=>r.dataset.row==='user' && r.getAttribute('data-item').startsWith(${JSON.stringify(`${agentRunId}:`)}))})()`),
    )
    check(at("16. while it runs the composer is busy like any run"), await ev(working))
    await shot(`g-agent-started-${width}-dark`)
    await inLight(() => shot(`g-agent-started-${width}-light`))
    const g16 = msg("16 sent during the agent's own turn")
    await typeAndSend(g16)
    await until(queuedEverywhere(g16), at("16. a message sent during it queues"), 20)
    check(at("16. a message sent during an agent-started run is queued, not sent"), attempts(g16) === 0)
    host.endRun()
    await sentOnce(g16, at("16. it goes after the agent's own run ends"))
    await until(`${inThread(g16)} && ${queuedNowhere(g16)}`, at("16. in the thread"), 30)
    check(
      at("16. it is drawn after the agent's turn"),
      await ev(`(()=>{const rows=[...document.querySelectorAll('[data-slot="conversation-content"] [data-row]')].filter(${visible}); const a=rows.findIndex(r=>r.hasAttribute('data-turn-start')); const m=rows.findIndex(r=>r.textContent.includes(${JSON.stringify(g16)})); return a>=0 && m>a})()`),
    )
    await until(`!(${working})`, at("16. its reply ends that run"), 50)

    // 17. Send now: only where the host takes a message into the running run.
    const nowHint = `/sends now|⌘|Ctrl/.test(${composers}.map(t=>t.placeholder).join(' '))`
    const nowControls = `[...document.querySelectorAll('[aria-label="Send now"]')].length + [...document.querySelectorAll('[role="menuitem"]')].filter(i=>/Send now/.test(i.textContent)).length`
    await startWorking()
    await until(working, at("17. the agent is working"))
    const q17 = msg("17 queued, no steer")
    await typeAndSend(q17)
    await until(queuedEverywhere(q17), at("17. queued without steer"))
    await typeOnly("a draft")
    if (narrow) {
      await clickAt(`${chipOf(q17)}.querySelector('[data-slot="queued-message-menu"] button')`)
      await until(`!!document.querySelector('[data-slot="dropdown-menu-content"]')`, at("17. the chip's menu opens without steer"), 20)
    } else {
      const chipBox = await ev(`(()=>{const r=${chipOf(q17)}.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
      await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...chipBox })
      await until(`getComputedStyle(${chipOf(q17)}.querySelector('[data-chip-actions]')).display!=='none'`, at("17. the chip's actions are out"), 20)
    }
    check(at("17. steer false: no Send now control, menu item or key hint anywhere in the page"), (await ev(nowControls)) === 0 && !(await ev(nowHint)))
    if (narrow) await pressKey("Escape")
    await clearComposer()
    await chipAction(q17, "Remove")
    await until(queuedNowhere(q17), at("17. removed"), 20)
    host.endRun()
    await until(`!(${working})`, at("17. free"))
    // The host takes it from now on: a reload reads its capabilities.
    host.mode.steer = true
    await reload()
    await until(chatShown, at("17. the chat after the reload"))
    const run17 = host.startRun()
    await until(working, at("17. the agent is working, with steer"))
    const steerPlaceholder = `Queue agent is working. Enter queues; ${"Ctrl+Enter"} sends now.`
    check(at("17. with steer the placeholder says Enter queues and Ctrl+Enter sends now"), await ev(`${composers}.every(t=>t.placeholder===${JSON.stringify(steerPlaceholder)})`))
    const runRow = `document.querySelector('[data-item=${JSON.stringify(`${run17}:${run17}-p`)}]')`
    /** Sent now exactly once, into the running run: one request with delivery now, drawn once after the run's own text, not queued, the run not stopped. */
    const sentNowOnce = async (text, label) => {
      await waitHost(() => host.turns.some((t) => t.text === text), `${label}: the host receives it`)
      await until(`${inThread(text)} && ${queuedNowhere(text)}`, `${label}: in the thread, not queued`, 30)
      await sleep(SETTLE_MS)
      const t = host.turns.filter((x) => x.text === text)
      const once = await ev(`[...document.querySelectorAll('[data-slot="conversation-content"] [data-row="user"]')].filter(${visible}).filter(r=>r.textContent.includes(${JSON.stringify(text)})).length`)
      const after = await ev(`(()=>{const r=${runRow}; const m=[...document.querySelectorAll('[data-slot="conversation-content"] [data-row="user"]')].find(r=>r.textContent.includes(${JSON.stringify(text)})); return !!r && !!m && !!(r.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING)})()`)
      check(
        `${label}: one request with delivery now into the running run (${t.map((x) => x.delivery).join(",")}), drawn once (${once}) inside it, not queued, the run not stopped`,
        t.length === 1 && attempts(text) === 1 && t[0].delivery === "now" && t[0].run === run17 && once === 1 && after && host.activeRun() === run17 && !host.aborted(run17),
      )
    }
    // From the composer, with the key.
    const k17 = msg("17 now by key")
    await typeOnly(k17)
    await pressKey("Enter", 2)
    await sentNowOnce(k17, at("17. Ctrl+Enter in the composer"))
    // From the composer, with the control beside Send.
    const c17 = msg("17 now by the control")
    await typeOnly(c17)
    await until(`[...document.querySelectorAll('form [aria-label="Send now"]')].filter(${visible}).length===1`, at("17. the Send now control is beside Send while drafting"), 20)
    // Pointing at it shows its name and key; then it is clicked.
    const nowBox = await ev(`(()=>{const b=[...document.querySelectorAll('form [aria-label="Send now"]')].find(${visible}).getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}})()`)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...nowBox })
    await until(`[...document.querySelectorAll('[data-slot="tooltip-content"]')].some(t=>t.textContent.includes('Send now') && t.textContent.includes('Ctrl⏎'))`, at("17. the control names its key"), 20)
    await sleep(400)
    await shot(`h-send-now-composer-${width}-dark`)
    await inLight(() => shot(`h-send-now-composer-${width}-light`))
    await clickAt(`[...document.querySelectorAll('form [aria-label="Send now"]')].find(${visible})`)
    await sentNowOnce(c17, at("17. the Send now control in the composer"))
    // From a chip: queued with Enter, then Send now on the chip (its overlay, or its menu at 390).
    const p17 = msg("17 now from a chip")
    await typeAndSend(p17)
    await until(queuedEverywhere(p17), at("17. queued first"), 20)
    check(at("17. Enter still queues while the agent works"), attempts(p17) === 0)
    if (narrow) {
      await clickAt(`${chipOf(p17)}.querySelector('[data-slot="queued-message-menu"] button')`)
      await until(`[...document.querySelectorAll('[data-slot="dropdown-menu-content"] [role="menuitem"]')].map(i=>i.textContent.trim()).join('|')==='Send now|Edit|Remove'`, at("17. the chip's menu offers Send now"), 20)
      await shot(`h-send-now-chip-menu-${width}-dark`)
      await inLight(() => shot(`h-send-now-chip-menu-${width}-light`))
      await clickAt(`[...document.querySelectorAll('[data-slot="dropdown-menu-content"] [role="menuitem"]')].find(i=>i.textContent.trim()==='Send now')`)
    } else {
      await chipAction(p17, "Send now", `h-send-now-chip-${width}`)
    }
    await sentNowOnce(p17, at(`17. Send now from a chip${narrow ? "'s menu" : ""}`))
    // A host that says it can, then cannot: the reason line, and the message stays queued.
    host.mode.steerRefused = true
    const r17 = msg("17 now, refused")
    await typeAndSend(r17)
    await until(queuedEverywhere(r17), at("17. queued for the refusal"), 20)
    if (narrow) {
      await clickAt(`${chipOf(r17)}.querySelector('[data-slot="queued-message-menu"] button')`)
      await until(`!!document.querySelector('[data-slot="dropdown-menu-content"]')`, at("17. menu"), 20)
      await clickAt(`[...document.querySelectorAll('[data-slot="dropdown-menu-content"] [role="menuitem"]')].find(i=>i.textContent.trim()==='Send now')`)
    } else await chipAction(r17, "Send now")
    await until(reasonIs("Not sent now. Queue agent cannot take a message while it works; it goes when it finishes."), at("17. steer refused: the line"), 30)
    check(at("17. steer_unsupported: the reason line says so, without Retry (it goes by itself), and the message stays queued"), !(await ev(hasRetry)) && (await ev(queuedEverywhere(r17))) && sentCount(r17) === 0)
    host.mode.steerRefused = false
    host.endRun()
    await sentOnce(r17, at("17. the refused one goes when the run ends"), 1)
    check(at("17. the run was never stopped by Send now"), !host.aborted(run17))
    await until(`!(${working})`, at("17. free again"))
    host.mode.steer = false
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
  host?.close()
  await stopAndRemove([browser, app], temp)
}
