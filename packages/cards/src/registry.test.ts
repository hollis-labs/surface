import assert from "node:assert/strict"
import { test } from "node:test"
import { createCardRegistry } from "./registry.ts"

test("a card resolves to its renderer, or to a miss that says why", () => {
  const r = createCardRegistry<string>()
  r.register("choice", "1", "ChoiceV1")
  r.register("choice", "2", "ChoiceV2")
  assert.deepEqual(r.resolve("choice"), { ok: true, component: "ChoiceV1", version: "1" })
  assert.deepEqual(r.resolve("choice", "2"), { ok: true, component: "ChoiceV2", version: "2" })
  assert.deepEqual(r.resolve("choice", "3"), {
    ok: false,
    miss: { code: "version-skew", kind: "choice", version: "3", known: ["1", "2"] },
  })
  assert.deepEqual(r.resolve("mystery"), { ok: false, miss: { code: "unknown-kind", kind: "mystery", version: "1" } })
  assert.throws(() => r.register("choice", "1", "Again"), /registered twice/)
})

test("cleanup removes one version and stale cleanup cannot remove a remount", () => {
  const registry = createCardRegistry<string>()
  const remove = registry.register("item", "1", "same-renderer")
  const removeV2 = registry.register("item", "2", "second-renderer")
  remove()
  assert.deepEqual(registry.resolve("item"), {
    ok: false,
    miss: { code: "version-skew", kind: "item", version: "1", known: ["2"] },
  })
  const remount = registry.register("item", "1", "same-renderer")
  remove()
  assert.equal(registry.resolve("item").ok, true)
  remount()
  removeV2()
  assert.deepEqual(registry.resolve("item"), { ok: false, miss: { code: "unknown-kind", kind: "item", version: "1" } })
})
