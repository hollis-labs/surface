#!/usr/bin/env node
// Bounded browser evidence. A built bundle is injected into an intercepted document;
// no HTTP app/dev server is started and every page network request is intercepted.
import { browserFixtureAliases, collectionDirectory } from "../web/sources.mjs"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { build as viteBuild } from "vite"
import tailwind from "@tailwindcss/vite"
import { freePort, openPage, sleep, stopAndRemove } from "../../scripts/rendered-browser.mjs"

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const outIndex = process.argv.indexOf("--out")
assert.ok(outIndex >= 0 && process.argv[outIndex + 1], "Pass --out <evidence directory outside the repository>")
const out = resolve(process.argv[outIndex + 1])
assert.ok(out !== repo && !out.startsWith(`${repo}/`), "Screenshots/evidence must be outside the public repository")
mkdirSync(out, { recursive: true })
const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
assert.ok(chrome, "Chrome is required for this check; it must not silently skip")
const temp = mkdtempSync(join(repo, "node_modules/.entity-browser-"))
const profile = mkdtempSync(join(tmpdir(), "entity-browser-profile-"))
let browser, page
const unexpectedNetwork = [], exceptions = [], consoleErrors = []
try {
  const aliases = Object.fromEntries(["page/sdk", "cards", "chat", "genui", "theme"].map((name) => [
    `@hollis-labs/surface-${name}`, name === "page/sdk" ? join(repo, "web/src/sdk/index.ts") : join(repo, `packages/${name}/src/index.ts`),
  ]))
  Object.assign(aliases, browserFixtureAliases())
  await build({ nodePaths: [join(repo, "node_modules")], entryPoints: [join(repo, "examples/web/src/cards/entity-browser.fixture.tsx")], outfile: join(temp, "fixture.js"), bundle: true, format: "iife", globalName: "entityFixture", platform: "browser", jsx: "automatic", alias: aliases, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"development"', "import.meta.env.DEV": "false" } })
  writeFileSync(join(temp, "fixture.css"), `@import "tailwindcss";\n@import "${join(repo, "registry/theme/surface.css")}";\n@source "${join(repo, "web/src")}";\n@source "${collectionDirectory()}";\nhtml, body { margin: 0; }\n`)
  await viteBuild({ configFile: false, root: temp, logLevel: "error", plugins: [tailwind()], build: { assetsInlineLimit: (file) => file.endsWith(".woff2") || undefined, outDir: join(temp, "css"), rollupOptions: { input: join(temp, "fixture.css") } } })
  const assets = join(temp, "css/assets")
  const css = readdirSync(assets).filter((name) => name.endsWith(".css")).map((name) => readFileSync(join(assets, name), "utf8")).join("\n")
  const js = readFileSync(join(temp, "fixture.js"), "utf8")
  const port = await freePort()
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { detached: true, stdio: "ignore" })
  page = await openPage(port, { onEvent(method, params) {
    if (method === "Runtime.exceptionThrown") exceptions.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === "Runtime.consoleAPICalled" && params.type === "error") consoleErrors.push(params.args.map((x) => x.value ?? x.description).join(" "))
    if (method === "Fetch.requestPaused") {
      const url = params.request.url
      if (url.startsWith("http://metadata.test/fixture")) {
        const html = `<!doctype html><html class="dark"><meta charset="utf-8"><title>Entity metadata browser fixture</title><style>${css}</style><body><div id="root"></div></body></html>`
        void page.send("Fetch.fulfillRequest", { requestId: params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: Buffer.from(html).toString("base64") })
      } else {
        unexpectedNetwork.push(url)
        void page.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })
      }
    }
  } })
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] })
  const ev = (expression) => page.evaluate(expression)
  const wait = async (expression, message) => {
    const deadline = Date.now() + 5000
    while (!await ev(expression)) {
      assert.ok(Date.now() < deadline, message)
      await sleep(25)
    }
  }
  const show = (cards) => ev(`entityFixture.show(${JSON.stringify(cards)})`)
  const text = (id) => ev(`document.querySelector('[data-case="${id}"]')?.textContent ?? ''`)
  const button = (id, label, title = false) => `Array.from(document.querySelectorAll('[data-case="${id}"] button')).filter(b => ${title ? "b.title" : "b.textContent.trim()"} === ${JSON.stringify(label)}).at(-1)`
  const click = async (expression) => {
    const box = await ev(`(() => { const b = ${expression}; if (!b || b.disabled) throw Error('Missing or disabled control'); b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box })
    await page.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...box })
    await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...box })
  }
  const shot = async (name) => {
    await ev("window.scrollTo(0,0)")
    const metrics = await page.send("Page.getLayoutMetrics")
    const result = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: metrics.cssContentSize.width, height: metrics.cssContentSize.height, scale: 1 } })
    writeFileSync(join(out, `${name}.png`), Buffer.from(result.data, "base64"))
  }
  const evidence = []
  for (const width of [1280, 390]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false })
    await page.navigate(`http://metadata.test/fixture?width=${width}`)
    await ev(js)
    await ev("entityFixture.start()")
    const cards = [
      { id: "ops", kind: "ops.workstream", title: "Operations workstream", payload: { ref: "ops:example-flow", title: "Ship module independence", purpose: "Review the selected module contribution.", stage: "review", progress: { done: 2, total: 4 } } },
      { id: "agent", kind: "ops.agent", title: "Agent session", payload: { ref: "agent:example", title: "Review worker", summary: "Checking metadata ownership.", model: "fixture-model", host: "example-host", status: "working", telemetry: { tokens_pct: 24 } } },
      { id: "host", kind: "ops.host", title: "Fleet host", payload: { ref: "host:example-host", title: "example-host", summary: "Synthetic fleet fixture", telemetry: { cpu_pct: 12, mem_pct: 32, disk_pct: 44, uptime: "UP 2d" } } },
      { id: "registry", kind: "registry.record", title: "Registry record", payload: { ref: "registry:project:example", title: "Example project", summary: "Selected Registry body.", relations: [{ predicate: "uses", target: "module-contract" }] } },
      { id: "tracker", kind: "tracker.item", title: "Tracker item", payload: { ref: "tracker:example-item", title: "Inspect the browser evidence", summary: "Selected Trackers body.", status: "done", tags: ["verification"] } },
      { id: "unknown", kind: "missing.item", title: "Unknown module", payload: { title: "Fallback remains readable" } },
      { id: "hydrated", kind: "registry.record", payload: { ref: "registry:project:hydrated" } },
      { id: "question", kind: "entity", title: "Shared entity question", blocking: true, payload: { question: "Open the owning module?", entities: [{ entity_kind: "registry.record", ref: "registry:project:footer", title: "Footer record", summary: "One generic footer." }, { entity_kind: "tracker.item", ref: "tracker:second", title: "Second body", summary: "Same question." }] } },
    ]
    await show(cards)
    await wait(`document.querySelector('[data-case="hydrated"]').textContent.includes('Hydrated project:hydrated')`, "real hydration effect did not update the card")
    assert.match(await text("registry"), /uses:.*module-contract/)
    assert.match(await text("tracker"), /verification/)
    assert.match(await text("unknown"), /This app has no way to draw this kind of card/)
    assert.match(await text("hydrated"), /Resolved from the mocked Cite transport/)
    assert.equal(await ev(`document.querySelectorAll('[data-case="question"] [data-slot="card-entity"]').length`), 1)
    const layout = await ev(`({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,cards:[...document.querySelectorAll('[data-case]')].map(e=>({id:e.dataset.case,width:e.getBoundingClientRect().width}))})`)
    assert.ok(layout.scrollWidth <= width + 1, `page overflow at ${width}: ${layout.scrollWidth}`)
    await shot(`selected-${width}`)
    for (const [id, label] of [["ops", "Open Workstream Detail"], ["agent", "Inspect Agent Session"], ["host", "Open in Ops Fleet"], ["registry", "Open in Registry Wiki"], ["tracker", "Open in Trackers"], ["hydrated", "Open in Registry Wiki"]]) await click(button(id, label, true))
    const commands = (await ev("entityFixture.evidence()")).requests.filter((r) => r.path.startsWith("/api/commands/"))
    assert.deepEqual(commands.map((r) => [r.path, r.body]), [
      ["/api/commands/ops.open", { args: { id: "example-flow" } }],
      ["/api/commands/ops.open", { args: { layout: "agents" } }],
      ["/api/commands/ops.open", { args: { layout: "fleet", host: "example-host" } }],
      ["/api/commands/registry.open", { args: { id: "project:example" } }],
      ["/api/commands/trackers.open", { args: { id: "example-item" } }],
      ["/api/commands/registry.open", { args: { id: "project:hydrated", via: "cite" } }],
    ])
    await click(button("question", "Open in Module"))
    await wait(`document.querySelector('[data-case="question"] [data-slot="card-receipt"]') !== null`, "answered shared footer stayed active")
    await click(button("ops", "Dismiss"))
    await wait(`!${button("ops", "Dismiss")}`, "dismissal footer did not close")
    const other = { id: "other", kind: "tracker.item", blocking: true, payload: { title: "Alternative answer", summary: "Exercise the generic Other control.", question: "What should happen next?", options: [{ id: "continue", label: "Continue" }] } }
    await show([other])
    await click(button("other", "Other…"))
    await click(`document.querySelector('[data-case="other"] input[placeholder^="Other:"]')`)
    await page.send("Input.insertText", { text: "Check the next item" })
    await shot(`other-${width}`)
    await click(button("other", "Send"))
    await wait(`document.querySelector('[data-case="other"] [data-slot="card-receipt"]') !== null`, "Other response did not close options")
    const responses = (await ev("entityFixture.evidence()")).requests.filter((r) => r.path.endsWith("/response"))
    assert.deepEqual(responses.map((r) => [r.path, r.body]), [
      ["/api/cards/question/response", { status: "submitted", answers: [{ questionId: "question", value: "open" }] }],
      ["/api/cards/ops/response", { status: "canceled" }],
      ["/api/cards/other/response", { status: "submitted", answers: [{ questionId: "other", value: "other", note: "Check the next item" }] }],
    ])
    assert.deepEqual((await ev("entityFixture.evidence()")).requests.filter((r) => r.path.startsWith("/api/commands/")).at(-1).body, { args: { id: "project:footer" } })
    const slow = (name) => ({ id: "race", kind: "registry.record", payload: { ref: `registry:project:slow-${name}` } })
    await show([slow("old")])
    await wait(`entityFixture.evidence().pending.some(p => p.id === 'project:slow-old')`, "old hydration missing")
    await show([slow("new")])
    await wait(`entityFixture.evidence().pending.some(p => p.id === 'project:slow-new')`, "new hydration missing")
    assert.equal((await ev("entityFixture.evidence()")).pending.find((p) => p.id === "project:slow-old").aborted, true)
    await ev(`entityFixture.release('project:slow-new', 'Current hydrated record')`)
    await wait(`document.querySelector('[data-case="race"]').textContent.includes('Current hydrated record')`, "new resolve did not hydrate")
    await ev(`entityFixture.release('project:slow-old', 'STALE OLD RECORD')`)
    await sleep(75)
    assert.doesNotMatch(await text("race"), /STALE OLD RECORD/)
    await show([slow("unmount")])
    await wait(`entityFixture.evidence().pending.some(p => p.id === 'project:slow-unmount')`, "unmount hydration missing")
    await ev("entityFixture.unmount()")
    assert.equal((await ev("entityFixture.evidence()")).pending.find((p) => p.id === "project:slow-unmount").aborted, true)
    await show([{ id: "remount", kind: "registry.record", payload: { title: "Fresh remount", summary: "Old pending work must not reappear." } }])
    await ev(`entityFixture.release('project:slow-unmount', 'STALE UNMOUNTED RECORD')`)
    await sleep(75)
    assert.equal(await ev(`document.body.textContent.includes('STALE UNMOUNTED RECORD')`), false)
    await shot(`cleanup-${width}`)
    await ev("entityFixture.unmount(); entityFixture.select([])")
    await show([{ id: "absent", kind: "ops.agent", title: "Unselected module", payload: { title: "Readable fallback" } }])
    assert.match(await text("absent"), /This app has no way to draw this kind of card/)
    assert.equal(await ev(`document.querySelectorAll('[data-case="absent"] button').length`), 0)
    await shot(`absent-${width}`)
    const result = await ev("entityFixture.evidence()")
    assert.deepEqual(result.unexpected, [])
    assert.ok(result.pending.every((p) => p.hasSignal && p.aborted && p.released), "effect cleanup must abort all held requests")
    evidence.push({ width, layout, ...result })
    await ev("entityFixture.stop()")
    console.log(`PASS ${width}: selected bodies, hydration, owning commands, shared/Other/dismiss/closed footers, stale payload/unmount cleanup and absent fallback`)
  }
  // A browser may ask for a favicon; it is intercepted and never reaches a service.
  assert.ok(unexpectedNetwork.every((url) => url === "http://metadata.test/favicon.ico"), JSON.stringify(unexpectedNetwork))
  assert.deepEqual(exceptions, [])
  assert.deepEqual(consoleErrors.filter((message) => !message.includes("favicon")), [])
  writeFileSync(join(out, "evidence.json"), JSON.stringify({ evidence, unexpectedNetwork, exceptions, consoleErrors }, null, 2))
  console.log(`Evidence and screenshots: ${out}`)
} finally {
  page?.close()
  await stopAndRemove([browser], profile)
  await stopAndRemove([], temp)
}
