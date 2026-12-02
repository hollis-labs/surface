import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { after, test } from "node:test"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { createDefaultRefRegistry, detectRefs, parseTachHref } from "../../../web/src/cite/core/index.ts"
import { aliases } from "../sources.mjs"

// Bundle the real renderers and module contributions against the public SDK, with the
// same installed registry components as the app. No server or live app is started.
const root = resolve(import.meta.dirname, "../../..")
const temp = mkdtempSync(join(root, "node_modules/.metadata-test-"))
after(() => rmSync(temp, { recursive: true, force: true }))
await build({
  entryPoints: [join(root, "examples/web/src/metadata.fixture.tsx")],
  outfile: join(temp, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  packages: "external",
  jsx: "automatic",
  alias: aliases(),
})
const page = await import(pathToFileURL(join(temp, "fixture.mjs")).href)

test("absent modules use generic text/card/slot fallback; selected modules render their own bodies", () => {
  const card = {
    id: "sample",
    kind: "ops.agent",
    payload: { title: "Worker", model: "test-model", summary: "Working", entity_kind: "ops.agent" },
  }
  assert.match(page.render(card), /This app has no way to draw this kind of card/)
  assert.equal(parseTachHref("tach:torque/CW-20261019-0028", page.registry), null)
  assert.equal(page.resolveCiteSlots({ kind: "tether.agent", canonical: "x" }, { title: "Agent" }).visual, undefined)
  const remove = page.install(["ops", "registry", "tether", "not-compiled"])
  assert.match(page.render(card), /test-model/)
  assert.match(page.render(card), /Dismiss/)
  assert.deepEqual(page.entityTarget("ops.agent", "agent:one"), { command: "ops.open", args: { layout: "agents" } })
  assert.deepEqual(page.entityTarget("registry.record", "registry:project:one"), {
    command: "registry.open",
    args: { id: "project:one" },
  })
  assert.match(
    page.render({ id: "legacy", kind: "entity", payload: { ref: "agent:one", model: "legacy-model" } }),
    /legacy-model/,
  )
  assert.match(
    page.render({
      ...card,
      payload: { ...card.payload, question: "Proceed?", options: [{ id: "yes", label: "Yes please" }] },
    }),
    /Yes please/,
  )
  assert.doesNotMatch(page.render({ ...card, status: "submitted" }), /Dismiss/)
  assert.deepEqual(parseTachHref("tach:torque/cw-20261019-0028", page.registry), {
    kind: "torque.task",
    canonical: "CW-20261019-0028",
  })
  const mixed = page.render({
    id: "mixed",
    kind: "entity",
    payload: {
      question: "Choose?",
      entities: [
        card.payload,
        {
          entity_kind: "registry.record",
          id: "record",
          title: "Record",
          relations: [{ predicate: "uses", target: "sample" }],
        },
      ],
    },
  })
  assert.match(mixed, /test-model/)
  assert.match(mixed, /uses:.*sample/)
  assert.equal((mixed.match(/data-slot="card-entity"/g) ?? []).length, 1)
  assert.equal(page.resolveCiteSlots({ kind: "tether.agent", canonical: "x" }, { title: "Agent" }).visual.type, "state")
  assert.equal(page.cardRegistry.resolve("tracker.item").ok, false)
  remove()
  assert.equal(page.entityTarget("ops.agent", "agent:one"), undefined)
  assert.match(page.render(card), /This app has no way to draw this kind of card/)
  assert.equal(parseTachHref("tach:torque/CW-20261019-0028", page.registry), null)
  assert.equal(page.resolveCiteSlots({ kind: "tether.agent", canonical: "x" }, { title: "Agent" }).visual, undefined)
  const again = page.install(["ops"])
  assert.match(page.render(card), /test-model/)
  remove() // stale cleanup must not remove the new registration
  assert.match(page.render(card), /test-model/)
  again()
})

test("Cite config reload honors latest response, live scanner config, caller overrides, and unmount cleanup", async () => {
  const oldFetch = globalThis.fetch
  const oldEventSource = globalThis.EventSource
  const pending: ((value: Response) => void)[] = []
  let event: ((e: { data: string }) => void) | undefined
  globalThis.fetch = (() => new Promise<Response>((resolve) => pending.push(resolve))) as typeof fetch
  globalThis.EventSource = class {
    addEventListener(_name: string, listener: typeof event) {
      event = listener
    }
  } as unknown as typeof EventSource
  const stop = page.watchCiteConfig()
  const remove = page.install(["tether"])
  const respond = (index: number, owner: string) =>
    pending[index](
      new Response(
        JSON.stringify({
          kinds: [{ kind: "tesseract.item", label: "Memory", module: "tether" }],
          config: { repo_shortcuts: [`${owner}/app`] },
        }),
      ),
    )
  try {
    const first = page.initCite(true)
    respond(0, "first")
    await first
    assert.equal(detectRefs("app#2", page.registry)[0].canonical, "github:first/app#2")
    const override = createDefaultRefRegistry({ repoShortcuts: () => ["caller/app"] })
    page.connect()
    assert.ok(event)
    event({ data: JSON.stringify({ topic: "cite.config", data: {} }) })
    assert.equal(pending.length, 2)
    const newest = page.initCite(true)
    respond(2, "newest")
    await newest
    respond(1, "stale")
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(detectRefs("app#2", page.registry)[0].canonical, "github:newest/app#2")
    assert.equal(detectRefs("app#2", override)[0].canonical, "github:caller/app#2")
    assert.equal(page.registry.has("tesseract.item"), true)
    const abandoned = page.initCite(true)
    stop()
    respond(3, "abandoned")
    await abandoned
    assert.deepEqual(page.citeConfig(), {})
    assert.equal(page.canResolve("tesseract.item"), false)
    assert.ok(event)
    event({ data: JSON.stringify({ topic: "cite.config", data: {} }) })
    assert.equal(pending.length, 4)
  } finally {
    stop()
    remove()
    globalThis.fetch = oldFetch
    globalThis.EventSource = oldEventSource
  }
})
