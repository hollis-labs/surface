import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { after, test } from "node:test"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { createCardRegistry } from "../../packages/cards/src/registry.ts"
import { createDefaultRefRegistry, createRefRegistry, detectRefs, parseTachHref } from "./cite/core/index.ts"
import { getCiteTemplate } from "./cite/template-registry.ts"
import { installMetadata, selectedModules } from "./metadata.ts"
import type { CardProps, Desk, ModuleWeb } from "./sdk/types.ts"

// Bundle the real renderers and module contributions against the public SDK, with the
// same installed registry components as the app. No server or live app is started.
const root = resolve(import.meta.dirname, "../..")
const temp = mkdtempSync(join(root, "node_modules/.metadata-test-"))
after(() => rmSync(temp, { recursive: true, force: true }))
await build({
  entryPoints: [join(root, "web/src/metadata.fixture.tsx")],
  outfile: join(temp, "fixture.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  packages: "external",
  jsx: "automatic",
  alias: {
    "@": join(root, "web/src"),
    "@hollis-labs/surface-page/sdk": join(root, "web/src/sdk/index.ts"),
    "@hollis-labs/surface-cards": join(root, "packages/cards/src/index.ts"),
    "@hollis-labs/surface-chat": join(root, "packages/chat/src/index.ts"),
    "@hollis-labs/surface-genui": join(root, "packages/genui/src/index.ts"),
    "@hollis-labs/surface-theme": join(root, "packages/theme/src/index.ts"),
  },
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

test("composition cleanup revokes retained callbacks and failed installs roll back", async () => {
  const registry = createRefRegistry()
  const cards = createCardRegistry<(props: Omit<CardProps, "api" | "desk">) => unknown>()
  let called = 0
  let captured: CardProps | undefined
  let receivedSignal: AbortSignal | undefined
  const api = {
    get: async <T>(_path: string, options?: { signal?: AbortSignal }) => {
      receivedSignal = options?.signal
      called++
      return null as T
    },
    post: async <T>() => null as T,
    put: async <T>() => null as T,
    del: async <T>() => null as T,
    url: (p: string) => p,
  }
  const desk = { run: async () => "host desk" } as unknown as Desk
  const options = {
    desk,
    register: cards.register,
    api: () => api,
    draw: (_component: unknown, props: CardProps) => {
      captured = props
      return null
    },
  }
  const kind = {
    id: "fixture.item",
    label: "Item",
    icon: "file",
    priority: 50,
    scan: () => [],
    open: () => ({ type: "none" as const }),
  }
  const module: ModuleWeb = {
    views: {},
    cards: { "fixture.item": () => null },
    citeKinds: () => [kind],
    citeTemplates: { "fixture.item": () => ({ lead: "selected" }) },
  }
  assert.deepEqual(selectedModules({ fixture: module }, [{ id: "missing" }]), {})
  const remove = installMetadata({ fixture: module }, registry, {}, options)
  const found = cards.resolve("fixture.item")
  assert.equal(found.ok, true)
  if (!found.ok) return
  found.component({
    card: { id: "one", kind: kind.id },
    respond: async () => {
      called++
    },
  })
  assert.ok(captured)
  assert.equal(captured.desk, desk)
  assert.equal(await captured.desk.run("fixture.open"), "host desk")
  const abort = new AbortController()
  await captured.api.get("/item", { signal: abort.signal })
  assert.equal(receivedSignal, abort.signal)
  abort.abort()
  assert.equal(receivedSignal.aborted, true)
  await captured.respond({ status: "submitted" })
  assert.equal(called, 2)
  remove()
  await assert.rejects(captured.api.get("/item"), /no longer selected/)
  await assert.rejects(captured.respond({ status: "submitted" }), /no longer selected/)
  assert.equal(
    found.component({
      card: { id: "one", kind: kind.id },
      respond: async () => {
        called++
      },
    }),
    null,
  )
  assert.equal(called, 2)
  assert.equal(registry.has(kind.id), false)
  assert.equal(getCiteTemplate(kind.id), undefined)
  assert.equal(cards.resolve(kind.id).ok, false)
  assert.throws(
    () => installMetadata({ a: module, b: { ...module, citeTemplates: {} } }, registry, {}, options),
    /already registered/,
  )
  assert.equal(registry.has(kind.id), false)
  assert.equal(cards.resolve(kind.id).ok, false)
  assert.equal(getCiteTemplate(kind.id), undefined)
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
