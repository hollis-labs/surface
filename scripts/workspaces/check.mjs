import { once } from "node:events"
import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { mkdtempSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as delay } from "node:timers/promises"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const out = resolve(process.argv[2] || "../review")
const program = resolve(process.argv[3] || "../journals")
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), "journals-"))
let child
async function start() {
  child = spawn(program, ["serve"], {
    env: {
      HOME: data,
      XDG_CONFIG_HOME: data,
      PATH: process.env.PATH,
      JOURNALS_DATA_DIR: data,
      JOURNALS_PAGE: resolve(process.argv[4] || "web/dist"),
      SURFACE_AGENT_RUNNER: "scripted",
      SURFACE_AGENT_CONFIG: join(data, "missing.json"),
      SURFACE_AGENT_SCRIPT_DELAY: "0s",
    },
    stdio: ["ignore", "pipe", "inherit"],
  })
  for await (const line of createInterface({ input: child.stdout }))
    if (line.startsWith("http://127.0.0.1:")) return line
  throw new Error("No host address")
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode) return
  const done = once(child, "exit")
  child.kill("SIGINT")
  await done
}
function check(ok, description) {
  if (!ok) throw new Error(description)
  console.log("PASS", description)
}
const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || "chrome" })
const profiles = [
  { username: "ember", record: "Transit log", selection: "Dusk", note: "Check the western bridge before departure." },
  { username: "river", record: "Clinic roster", selection: "Midnight", note: "Bring fresh linen for the night watch." },
]
async function seat(base, profile) {
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width: 1200, height: 760 },
    extraHTTPHeaders: { "X-Requested-With": "XMLHttpRequest" },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(4500)
  page.on("pageerror", (e) => console.error("Browser", e.message))
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("Failed to load resource"))
      console.error(msg.text().slice(0, 180))
  })
  const request = async (path, body) => {
    const res = await context.request.fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Origin: base },
      data: body,
    })
    const text = await res.text()
    if (!res.ok()) throw new Error(path + " " + res.status() + " " + text.slice(0, 150))
    return text ? JSON.parse(text) : null
  }
  const button = (name) => page.getByRole("button", { name, exact: true }).first()
  const account = { username: profile.username, password: randomUUID() }
  return { ...profile, account, page, context, request, button }
}

async function readDesk(s) {
  const { context, situation } = await s.request("/api/context")
  check(
    context?.ref === "journal:" + s.record && context?.selection === s.selection,
    s.username + " focused " + s.record + " · " + s.selection,
  )
  const desk = await s.request("/api/desk")
  const other = profiles.find((p) => p.username !== s.username)
  check(
    desk.wins.some((w) => w.id === desk.focus && w.key === s.record && w.state?.selection === s.selection) &&
      !desk.wins.some((w) => w.key === other.record),
    s.username + " private windows and selection",
  )
  check(!JSON.stringify(situation).includes(other.record), s.username + " account-scoped agent situation")
}
async function capture(s, stage) {
  await s.page.screenshot({ path: join(out, s.username + "-" + stage + ".png") })
}
async function browserState(s) {
  await s.page
    .getByText(s.username + " · Personal journal", { exact: true })
    .first()
    .waitFor()
  await s.page.getByRole("heading", { name: s.record, exact: true }).first().waitFor()
  await s.page.waitForFunction(
    (note) => [...document.querySelectorAll("textarea")].some((t) => t.value === note),
    s.note,
  )
  await readDesk(s)
}
async function conversation(s) {
  const base = "/api/agent"
  const { conversation_id: id } = await s.request(base + "/agents/journals/conversation", {})
  const path = base + "/conversations/" + id
  const { attachment_id: attachment } = await s.request(path + "/attachments", {
    role: "controller",
    stream: "committed",
  })
  const message = s.username + " private weather report"
  await s.request(path + "/turns", { attachment, text: message })
  for (let attempt = 0; attempt < 40; attempt++) {
    const h = JSON.stringify(await s.request(path + "/history?runs=8"))
    if (h.includes("You said: " + message)) return path
    await delay(100)
  }
  throw new Error("Scripted conversation was not replayed")
}
try {
  const base = await start()
  console.log("One Surface host and two Chromium contexts")
  const [a, b] = await Promise.all(profiles.map((p) => seat(base, p)))
  const both = [a, b]
  check((await a.context.request.get("/api/desk")).status() === 401, "signed-out desk denied")
  await a.request("/api/setup", a.account)
  await a.request("/api/identity/users", { ...b.account, role: "member" })
  await b.request("/api/login", b.account)
  const issued = await b.request("/api/identity/me/keys", { name: "example reader", scopes: ["journals.read"] })
  const machine = await fetch(base + "/api/desk", { headers: { Authorization: "Bearer " + issued.key } })
  check(machine.status === 403, "service key cannot target a personal workspace")
  await Promise.all(
    both.map(async (s) => {
      s.chat = await conversation(s)
    }),
  )
  for (const [s, other] of [
    [a, b],
    [b, a],
  ]) {
    const h = JSON.stringify(await s.request(s.chat + "/history?runs=8"))
    check(
      h.includes(s.username + " private weather report") && !h.includes(other.username),
      s.username + " scripted transcript isolated",
    )
    const foreign = await s.context.request.get(other.chat + "/history?runs=8")
    check(foreign.status() === 404 || foreign.status() === 403, s.username + " foreign conversation denied")
  }
  for (const s of both) {
    await s.page.goto("/")
    await s.button(s.record).click()
    await s.page.getByRole("heading", { name: s.record, exact: true }).first().waitFor()
    await s.button(s.selection).click()
    const input = s.page.getByRole("textbox", { name: "Private draft" }).first()
    await input.fill(s.note)
    await s.button("Save privately").click()
    await s.page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some((b) => b.textContent === "Save privately" && b.disabled),
    )
    await s.page.getByRole("button", { name: s.selection, pressed: true }).waitFor()
    await browserState(s)
  }
  for (const s of both) {
    console.log("Reload", s.username)
    await s.page.reload()
    await browserState(s)
    await s.page.evaluate(() => {
      window.events = []
      const stream = new EventSource("/api/events")
      stream.addEventListener("surface", (e) => window.events.push(JSON.parse(e.data)))
    })
    await s.page.waitForFunction(() => window.events.some((e) => e.topic === "desk.changed"))
  }
  for (const s of both) {
    await s.request("/api/events", { topic: "page.private", data: { tag: s.username } })
    await s.request("/api/marks", { ref: "journal:common", body: s.username + " mark" })
  }
  const unsaved = b.note + " Unsaved addition."
  await b.page.getByRole("textbox", { name: "Private draft" }).fill(unsaved)
  console.log("Advance the shared clock during River's unsaved edit")
  await a.button("Advance shared phase").click()
  for (const s of both) {
    await s.page.getByText("Shared phase 1", { exact: true }).first().waitFor()
    await browserState(s === b ? { ...s, note: unsaved } : s)
    await capture(s, "shared")
  }
  check(
    !JSON.stringify(await a.request("/api/context")).includes(unsaved),
    "unsaved remote edit absent from agent context",
  )
  for (const s of both)
    s.card = await s.request("/api/cards", {
      kind: "info",
      title: s.username + " card",
      payload: { body: "Private notice" },
    })
  for (const [s, other] of [
    [a, b],
    [b, a],
  ]) {
    const marks = JSON.stringify(await s.request("/api/marks?ref=journal%3Acommon"))
    check(
      marks.includes(s.username + " mark") && !marks.includes(other.username + " mark"),
      s.username + " private marks at common ref",
    )
    const cards = JSON.stringify(await s.request("/api/cards?all=1"))
    check(
      cards.includes(s.username + " card") && !cards.includes(other.username + " card"),
      s.username + " private cards",
    )
    check(
      (await s.context.request.get("/api/cards/" + other.card.id)).status() === 404,
      s.username + " foreign card invisible",
    )
    const events = await s.page.evaluate(() => window.events)
    check(
      events.some((e) => e.topic === "page.private" && e.data.tag === s.username) &&
        !events.some((e) => e.topic === "page.private" && e.data.tag === other.username) &&
        events.some((e) => e.topic === "journal.advanced"),
      s.username + " private SSE and shared invalidation",
    )
    check(
      !(await s.request("/api/m/journal/draft/" + encodeURIComponent(other.record))),
      s.username + " other draft absent",
    )
    await s.context.close()
  }
  await stop()
  console.log("Restart with fresh contexts")
  const restored = await start()
  for (const s of both) {
    const seat2 = await seat(restored, s)
    await seat2.request("/api/login", s.account)
    await seat2.page.goto("/")
    await browserState(seat2)
    check(
      JSON.stringify(await seat2.request(s.chat + "/history?runs=8")).includes(s.username + " private weather report"),
      s.username + " persisted chat after process restart",
    )
    await seat2.context.close()
  }
  console.log("Done")
} finally {
  await browser.close()
  await stop()
  rmSync(data, { recursive: true, force: true })
}
