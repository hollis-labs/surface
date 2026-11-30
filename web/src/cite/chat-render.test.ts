/**
 * References in the Agent chat, end to end on the page's side: the wire's events (streamed
 * deltas, and a history replay without them) are reduced into chat items by the chat store's
 * reducer, and the items are drawn by the chat's own ItemView, Markdown and Cite
 * (./chat-render.fixture.tsx, bundled here with esbuild). Two exact messages had their
 * references go missing for the owner; each must keep a readable reference, its prose and its
 * punctuation in every state the resolver can be in, and a copy of the text must give the
 * reference back (in Chromium a draggable chip is left out of a selection, so a copy had a gap
 * where each reference was).
 *
 * The server render runs everywhere. The copy and layout checks need Chrome or Chromium
 * (CHROME=<path>, else the usual places); without one they are skipped, saying so.
 */
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { after, before, describe, it } from "node:test"
import { pathToFileURL } from "node:url"
import { type BuildOptions, build } from "esbuild"
import { reduceConversation } from "../../../packages/chat/src/conversation-reduce.ts"
import { type ChatItem, initialState } from "../../../packages/chat/src/reduce.ts"
import type { StreamEvent } from "../../../packages/chat/src/stream.ts"

const repo = resolve(import.meta.dirname, "../../..")
const web = join(repo, "web")

const DECISION = "Your decision is recorded at tesseract:01M8MHQQF6W340MQ8VMVTSN6Q8."
const PR = "Updated and merged [PR #46](https://github.com/example-org/example-repo/pull/46); remote main is 4d584dc."
const PR_URL = "https://github.com/example-org/example-repo/pull/46"
const PR_ID = "github:example-org/example-repo#46"
const ULID = "01M8MHQQF6W340MQ8VMVTSN6Q8"
// A message with a code block, and its twin with prose where the reference was.
const CODE = (ref: string) => `Run this:\n\n\`\`\`ts\nconst a = 1\n\`\`\`\n\nThen see ${ref}.`
const DRAFT = "draft in a textarea"
const TYPED = "typed in an input"
// The control: a reference of a kind that has drawn as a chip since Cite began.
const CONTROL = "Fixed in CW-20261119-0064, see the notes."

// ---------- The resolver the page asks (GET /api/cite, /api/cite/resolve) ----------

type Mode = "found" | "not-found" | "error" | "hang"
/** How the resolver answers each id; an id not listed is found. */
const modes = new Map<string, Mode>()
const entities: Record<string, Record<string, unknown>> = {
  [ULID]: {
    kind: "tesseract.item",
    canonical: ULID,
    title: "Decision: keep the roster picker behind a setting",
    subtitle: "workspace · decision",
  },
  [PR_ID]: { kind: "forge.pr", canonical: PR_ID, title: "Seeded PR 46", url: PR_URL, status: { label: "merged" } },
}
const SERVED = [
  { kind: "tesseract.item", label: "Tesseract item", module: "tesseract" },
  { kind: "forge.pr", label: "Pull request", module: "surface" },
]

/** The cite API's answer to a path, or null to never answer (a lookup that hangs). */
function citeAnswer(path: string): { status: number; body: unknown } | null {
  const u = new URL(path, "http://page")
  if (u.pathname === "/api/cite") return { status: 200, body: { kinds: SERVED } }
  if (u.pathname !== "/api/cite/resolve") return { status: 404, body: { error: "no such route" } }
  const ids = (u.searchParams.get("ids") ?? "").split(",").map(decodeURIComponent)
  const ask = ids.map((id) => modes.get(id) ?? "found")
  if (ask.includes("hang")) return null
  if (ask.includes("error")) return { status: 502, body: { error: "the resolver is unavailable" } }
  const results: Record<string, unknown> = {}
  for (const [i, id] of ids.entries()) results[id] = ask[i] === "not-found" ? null : (entities[id] ?? null)
  return { status: 200, body: { results } }
}

// ---------- The wire: a turn as streamed deltas, and as a history replay ----------

let seq = 0
const ev = (e: Omit<StreamEvent, "seq">): StreamEvent => ({ ...e, seq: ++seq })

/** Pieces of a text cut at the given offsets. */
const cut = (s: string, at: number[]) => [...at, s.length].map((n, i) => s.slice(i ? at[i - 1] : 0, n))

/**
 * A turn of assistant messages, one text part each (or, with `parts`, one message of consecutive
 * text parts, which the chat draws as one text). Live: every delta. History: no deltas, as the
 * host replays it.
 */
function wire(texts: string[], how: "live" | "history" | "streaming", parts = false): StreamEvent[] {
  const run = `run-${seq}`
  const out = [ev({ verb: "run.start", run_id: run })]
  const message = (i: number) => (parts ? `m-${run}` : `m-${run}-${i}`)
  texts.forEach((text, i) => {
    const part = `text-${i}`
    if (!parts || i === 0)
      out.push(ev({ verb: "message.start", run_id: run, role: "assistant", message_id: message(i) }))
    out.push(ev({ verb: "part.start", run_id: run, part_id: part, kind: "text" }))
    // Cuts inside the scheme, the ULID, the link's label and its address.
    if (how !== "history")
      for (const piece of cut(text, [9, 33, 40, 52, 70]).filter(Boolean))
        out.push(ev({ verb: "part.delta", run_id: run, part_id: part, text: piece }))
    const open = how === "streaming" && i === texts.length - 1
    if (!open) out.push(ev({ verb: "part.end", run_id: run, part_id: part, final: { text } }))
    if (!open && (!parts || i === texts.length - 1))
      out.push(ev({ verb: "message.end", run_id: run, message_id: message(i) }))
  })
  if (how !== "streaming") out.push(ev({ verb: "run.finish", run_id: run, reason: "stop" }))
  return out
}

/** The text items the chat would draw for those events. */
function items(texts: string[], how: "live" | "history" | "streaming", parts = false): ChatItem[] {
  let state = initialState
  for (const e of wire(texts, how, parts)) state = reduceConversation(state, e)
  return state.ids.map((id) => state.items[id] as ChatItem).filter((it) => it.kind === "text")
}

// ---------- The fixture, bundled ----------

const bundleDir = join(repo, "node_modules/.cache/surface-cite-chat-test")
const common: BuildOptions = {
  entryPoints: [join(web, "src/cite/chat-render.fixture.tsx")],
  bundle: true,
  format: "esm",
  jsx: "automatic",
  loader: { ".css": "empty" },
  logLevel: "error",
  alias: {
    "@": join(web, "src"),
    "@hollis-labs/surface-page/sdk": join(web, "src/sdk/index.ts"),
    "@hollis-labs/surface-theme": join(repo, "packages/theme/src/index.ts"),
    "@hollis-labs/surface-chat": join(repo, "packages/chat/src/index.ts"),
    "@hollis-labs/surface-cards": join(repo, "packages/cards/src/index.ts"),
    "@hollis-labs/surface-genui": join(repo, "packages/genui/src/index.ts"),
  },
}

interface Fixture {
  initCite: () => Promise<void>
  requestRef: (ref: { kind: string; canonical: string }) => void
  renderItems: (items: ChatItem[]) => string
}
let fx: Fixture

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The chips in drawn HTML: kind, state, label, copy text, accessible name. */
function chips(html: string) {
  return [...html.matchAll(/<button[^>]*data-kind="([^"]+)"[^>]*>[\s\S]*?<span[^>]*>([^<]*)<\/span><\/button>/g)].map(
    (m) => {
      const tag = m[0].slice(0, m[0].indexOf(">"))
      const attr = (name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1]
      return {
        kind: m[1],
        state: attr("data-state"),
        label: m[2],
        copy: attr("data-cite-copy"),
        name: attr("aria-label"),
      }
    },
  )
}
/** What a reader sees of the drawn HTML: its text, with entities undone. */
const words = (html: string) =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")

/** Draw until every chip of the kind has left the idle and loading states (or time runs out). */
async function settled(list: ChatItem[], kind: string, want = (s?: string) => s !== "idle" && s !== "loading") {
  let html = fx.renderItems(list)
  for (
    let i = 0;
    i < 100 &&
    !chips(html)
      .filter((c) => c.kind === kind)
      .every((c) => want(c.state));
    i++
  ) {
    await sleep(10)
    html = fx.renderItems(list)
  }
  return html
}

const realFetch = globalThis.fetch
after(() => {
  globalThis.fetch = realFetch
})

before(async () => {
  mkdirSync(bundleDir, { recursive: true })
  const out = join(bundleDir, "fixture.node.mjs")
  // Packages stay outside the bundle so the test and the fixture share one React.
  await build({ ...common, platform: "node", packages: "external", outfile: out })
  // The page's relative /api/cite calls are answered here; anything else (CDP) goes out.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).startsWith("/api/")) return realFetch(input, init)
    const a = citeAnswer(String(input))
    if (!a) return new Promise(() => {})
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } })
  }) as typeof fetch
  fx = (await import(pathToFileURL(out).href)) as Fixture
  await fx.initCite()
})

describe("references in the Agent chat (server render of the chat's own components)", () => {
  it("draws both messages with their references, prose and punctuation, live and after a reload", async () => {
    for (const how of ["live", "history"] as const) {
      const list = items([DECISION, PR, CONTROL], how)
      assert.deepEqual(
        list.map((i) => i.kind === "text" && i.text),
        [DECISION, PR, CONTROL],
        `${how}: the reducer rebuilds the exact texts`,
      )
      const html = await settled(list, "forge.pr")
      const text = words(html)
      assert.match(
        text,
        /Your decision is recorded at 01M8…N6Q8\./,
        `${how}: the decision's chip sits before its period`,
      )
      assert.match(text, /Updated and merged PR #46; remote main is 4d584dc\./, `${how}: the PR's chip keeps its label`)
      const c = chips(html)
      assert.deepEqual(
        c.map(({ kind, state, label, copy }) => [kind, state, label, copy]),
        [
          ["tesseract.item", "found", "01M8…N6Q8", `tesseract:${ULID}`],
          ["forge.pr", "found", "PR #46", `[PR #46](${PR_URL})`],
          // Control: torque.task is not served here, so it is drawn and says it has no preview.
          ["torque.task", "unsupported", "CW-20261119-0064", "CW-20261119-0064"],
        ],
        `${how}: every reference is a chip with a label and copies as written`,
      )
      assert.match(
        html,
        new RegExp(`data-cite-href="${PR_URL.replace(/[/.]/g, "\\$&")}"`),
        `${how}: the PR keeps its address`,
      )
      assert.equal(c[2].name, "Torque task: CW-20261119-0064 (no preview available)")
    }
  })

  it("keeps the references readable while the answer is still streaming", () => {
    const list = items([DECISION, PR], "streaming")
    assert.equal(list.at(-1)?.kind === "text" && list.at(-1)?.streaming, true)
    const text = words(fx.renderItems(list))
    assert.match(text, /Your decision is recorded at 01M8…N6Q8\./)
    assert.match(text, /Updated and merged PR #46; remote main is 4d584dc\./)
  })

  it("draws a message the host cut into text parts as one text: one chip, and bold that is bold", async () => {
    // As the owner's chat stored it: a reference and a bold label each cut across two parts.
    const SPLIT = [
      "I wrote the evidence up as tesseract:01M8",
      "N6MY3REK6DRRT2S3CNZQ0V and replied.\n\n- **Message c",
      "leanup:** the routing",
    ]
    for (const how of ["live", "history", "streaming"] as const) {
      const list = items(SPLIT, how, true)
      assert.equal(list.length, 1, `${how}: one text item`)
      const html = fx.renderItems(list)
      const c = chips(html)
      assert.deepEqual(
        c.map(({ kind, copy }) => [kind, copy]),
        [["tesseract.item", "tesseract:01M8N6MY3REK6DRRT2S3CNZQ0V"]],
        `${how}: the reference is one chip`,
      )
      assert.match(html, /<strong[^>]*>Message cleanup:<\/strong>/, `${how}: the bold label is bold`)
      assert.doesNotMatch(words(html), /\*\*/, `${how}: no literal asterisks`)
      assert.match(words(html), /I wrote the evidence up as 01M8…ZQ0V and replied\./, `${how}: prose intact`)
    }
  })

  it("keeps text parts with a tool call between them apart", () => {
    let state = initialState
    const run = `run-${seq}`
    for (const e of [
      ev({ verb: "run.start", run_id: run }),
      ev({ verb: "message.start", run_id: run, role: "assistant", message_id: `m-${run}` }),
      ev({ verb: "part.start", run_id: run, part_id: "a", kind: "text" }),
      ev({ verb: "part.end", run_id: run, part_id: "a", final: { text: "Before the **call" } }),
      ev({ verb: "part.start", run_id: run, part_id: "t", kind: "tool_call", meta: { name: "Bash" } }),
      ev({ verb: "part.end", run_id: run, part_id: "t", final: {} }),
      ev({ verb: "part.start", run_id: run, part_id: "b", kind: "text" }),
      ev({ verb: "part.end", run_id: run, part_id: "b", final: { text: "** after it." } }),
    ])
      state = reduceConversation(state, e)
    const list = state.ids.map((id) => state.items[id] as ChatItem).filter((it) => it.kind === "text")
    assert.deepEqual(
      list.map((it) => it.kind === "text" && it.text),
      ["Before the **call", "** after it."],
    )
    const html = fx.renderItems(list)
    assert.doesNotMatch(html, /<strong/, "nothing is joined across the call")
  })

  it("keeps the reference and says so when the lookup hangs, fails or finds nothing", async () => {
    const cases: [Mode, string, string][] = [
      ["not-found", "not-found", "not found"],
      ["error", "error", "could not be looked up"],
      // Last: a lookup that never answers holds its kind's batch.
      ["hang", "loading", "looking it up"],
    ]
    for (const [mode, state, said] of cases) {
      // A fresh id per case, so the resolver's cache of the found one is not what is drawn.
      const id = `01M8MHQQF6W340MQ8VMVTSN6${mode === "hang" ? "A0" : mode === "error" ? "B1" : "C2"}`
      modes.set(id, mode)
      const message = `Your decision is recorded at tesseract:${id}.`
      const list = items([message], "live")
      fx.requestRef({ kind: "tesseract.item", canonical: id })
      const html = await settled(list, "tesseract.item", (s) => s === state)
      const [chip] = chips(html)
      assert.equal(chip?.state, state, `${mode}: the chip's state`)
      assert.equal(chip?.label, `${id.slice(0, 4)}…${id.slice(-4)}`, `${mode}: the label stays`)
      assert.equal(chip?.copy, `tesseract:${id}`, `${mode}: it still copies as written`)
      assert.equal(chip?.name, `Tesseract item: ${chip?.label} (${said})`, `${mode}: the state is said`)
      assert.match(words(html), new RegExp(`Your decision is recorded at ${chip?.label}\\.`), `${mode}: prose intact`)
    }
  })
})

// ---------- In a browser: the chips are laid out, and copying gives the references back ----------

function chromePath(): string | undefined {
  if (process.env.CHROME) return process.env.CHROME
  const known = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]
  const found = known.find((p) => existsSync(p))
  if (found) return found
  const cache = join(homedir(), ".cache/ms-playwright")
  if (!existsSync(cache)) return undefined
  for (const dir of readdirSync(cache)
    .filter((d) => d.startsWith("chromium-"))
    .sort()
    .reverse()) {
    const p = join(cache, dir, "chrome-linux64/chrome")
    if (existsSync(p)) return p
  }
  return undefined
}

describe("references in the Agent chat (in Chrome)", () => {
  const chrome = chromePath()
  let server: Server | undefined
  let browser: ReturnType<typeof spawn> | undefined
  let page:
    | { evaluate: (expr: string) => Promise<unknown>; send?: (m: string) => Promise<unknown>; close: () => void }
    | undefined
  const profile = mkdtempSync(join(tmpdir(), "cite-chat-test-"))
  const ev = async (expr: string) => {
    assert.ok(page, "the page is open")
    return page.evaluate(expr)
  }

  before(async () => {
    if (!chrome) return
    const out = join(bundleDir, "fixture.browser.js")
    await build({
      ...common,
      platform: "browser",
      outfile: out,
      globalName: "fixture",
      format: "iife",
      define: { "process.env.NODE_ENV": '"production"' },
    })
    const js = readFileSync(out)
    const lists = {
      live: items([DECISION, PR, CONTROL], "live"),
      history: items([DECISION, PR, CONTROL], "history"),
      code: items([CODE(`tesseract:${ULID}`)], "history"),
      twin: items([CODE("the notes")], "history"),
    }
    const mount = (id: keyof typeof lists) =>
      `fixture.mountItems(document.getElementById("${id}"), ${JSON.stringify(lists[id])})`
    server = createServer((req, res) => {
      const url = req.url ?? "/"
      if (url === "/") {
        res.setHeader("content-type", "text/html")
        res.end(
          // .uppercase as the theme has it: the code block's language label is "ts", shown as "TS".
          `<!doctype html><meta charset="utf-8"><style>.uppercase{text-transform:uppercase}</style><body>
          <div id="live"></div><div id="history"></div><div id="code"></div><div id="twin"></div>
          <textarea>${DRAFT}</textarea><input value="${TYPED}">
          <script src="/f.js"></script><script>
          fixture.initCite().then(() => { ${mount("live")}; ${mount("history")}; ${mount("code")}; ${mount("twin")} })</script>`,
        )
      } else if (url === "/f.js") {
        res.setHeader("content-type", "text/javascript")
        res.end(js)
      } else {
        const a = citeAnswer(url)
        if (!a) return
        res.statusCode = a.status
        res.setHeader("content-type", "application/json")
        res.end(JSON.stringify(a.body))
      }
    })
    await new Promise<void>((r) => server?.listen(0, "127.0.0.1", r))
    const port = (server.address() as { port: number }).port
    const { freePort, openPage } = await import(pathToFileURL(join(repo, "scripts/rendered-browser.mjs")).href)
    const cdp = await freePort()
    browser = spawn(
      chrome,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        `--remote-debugging-port=${cdp}`,
        `--user-data-dir=${profile}`,
        `http://127.0.0.1:${port}/`,
      ],
      // Its own process group, so its helpers go with it when it is stopped.
      { stdio: "ignore", detached: true },
    )
    page = await openPage(cdp)
    for (let i = 0; i < 100; i++) {
      const ready = await page?.evaluate(
        `document.querySelectorAll('[data-kind="forge.pr"][data-state="found"]').length === 2`,
      )
      if (ready) break
      await sleep(50)
    }
  })
  after(async () => {
    // Chrome writes its profile until it has exited: close it, wait, then remove the profile.
    await page?.send?.("Browser.close").catch(() => {})
    page?.close()
    const b = browser
    if (b?.pid && b.exitCode === null && b.signalCode === null) {
      const exited = new Promise((r) => b.once("exit", r))
      const stop = (signal: NodeJS.Signals) => {
        try {
          process.kill(-(b.pid as number), signal)
        } catch {
          // Already gone.
        }
      }
      if (!(await Promise.race([exited.then(() => true), sleep(2000).then(() => false)]))) {
        stop("SIGTERM")
        if (!(await Promise.race([exited.then(() => true), sleep(3000).then(() => false)]))) stop("SIGKILL")
      }
      await Promise.race([exited, sleep(2000)])
    }
    server?.close()
    for (let i = 0; ; i++) {
      try {
        rmSync(profile, { recursive: true, force: true })
        break
      } catch (err) {
        if (i >= 50) throw err
        await sleep(100)
      }
    }
    assert.equal(existsSync(profile), false, "the browser profile is removed")
  })

  it("lays every chip out with its label, live and after a reload", async (t) => {
    if (!chrome) return t.skip("no Chrome or Chromium found (set CHROME=<path>)")
    const boxes = (await page?.evaluate(
      `[...document.querySelectorAll("#live [data-kind], #history [data-kind]")].map((b) => { const r = b.getBoundingClientRect(); return [b.closest("#live, #history").id, b.dataset.kind, b.dataset.state, b.textContent, r.width > 20 && r.height > 8] })`,
    )) as [string, string, string, string, boolean][]
    assert.deepEqual(boxes, [
      ["live", "tesseract.item", "found", "01M8…N6Q8", true],
      ["live", "forge.pr", "found", "PR #46", true],
      ["live", "torque.task", "unsupported", "CW-20261119-0064", true],
      ["history", "tesseract.item", "found", "01M8…N6Q8", true],
      ["history", "forge.pr", "found", "PR #46", true],
      ["history", "torque.task", "unsupported", "CW-20261119-0064", true],
    ])
  })

  it("copies a message with its references as written, not with gaps", async (t) => {
    if (!chrome) return t.skip("no Chrome or Chromium found (set CHROME=<path>)")
    const copied = (await page?.evaluate(`(() => {
      const out = []
      for (const md of document.querySelectorAll("#live [data-slot=markdown]")) {
        const sel = getSelection(); sel.removeAllRanges()
        const range = document.createRange(); range.selectNodeContents(md); sel.addRange(range)
        const data = new DataTransfer()
        md.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }))
        // Without a handler the browser copies the selection as it is.
        out.push([data.getData("text/plain") || sel.toString(), data.getData("text/html")])
      }
      return out
    })()`)) as [string, string][]
    assert.deepEqual(
      copied.map(([plain]) => plain),
      [DECISION, PR, CONTROL],
    )
    assert.match(copied[1][1], new RegExp(`<a href="${PR_URL}">PR #46</a>; remote main is 4d584dc\\.`))
  })

  it("copies a code block beside a chip as the browser would, with the chip as written", async (t) => {
    if (!chrome) return t.skip("no Chrome or Chromium found (set CHROME=<path>)")
    const [withChip, twin] = (await ev(`(() => {
      const sel = getSelection()
      const select = (id) => { sel.removeAllRanges(); const r = document.createRange(); r.selectNodeContents(document.querySelector(id + " [data-slot=markdown]")); sel.addRange(r) }
      select("#code")
      const data = new DataTransfer()
      document.querySelector("#code [data-slot=markdown]").dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }))
      const copied = data.getData("text/plain")
      // The twin has no chip, so the handler stays out and this is the browser's own text.
      select("#twin")
      return [copied, sel.toString()]
    })()`)) as [string, string]
    assert.match(twin, /const a = 1/, "the twin's text is the browser's")
    // The browser's copy ignores text-transform; toString() does not, so the twin's label is "TS".
    assert.equal(withChip, twin.replace("TS\n", "ts\n").replace("the notes", `tesseract:${ULID}`))
    assert.match(
      withChip,
      /^Run this:\n\nts\nconst a = 1\nThen see tesseract:/,
      "the source's case, no extra blank line",
    )
  })

  it("keeps the text of inputs and textareas when Select All copies a page with chips", async (t) => {
    if (!chrome) return t.skip("no Chrome or Chromium found (set CHROME=<path>)")
    // The browser's own copy of Select All has the fields' values (toString() does not).
    const copied = (await ev(`(() => {
      document.execCommand("selectAll")
      const data = new DataTransfer()
      document.body.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }))
      return data.getData("text/plain")
    })()`)) as string
    for (const text of [DRAFT, TYPED]) assert.ok(copied.includes(text), `"${text}" is copied`)
    assert.ok(
      copied.includes(`tesseract:${ULID}`) && copied.includes(`[PR #46](${PR_URL})`),
      "and the chips as written",
    )
  })
})
