import assert from "node:assert/strict"
import { test } from "node:test"
import { createCardRegistry } from "../../packages/cards/src/registry.ts"
import { createRefRegistry } from "./cite/core/index.ts"
import { getCiteTemplate } from "./cite/template-registry.ts"
import { installMetadata, selectedModules } from "./metadata.ts"
import type { CardProps, Desk, ModuleWeb } from "./sdk/types.ts"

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
