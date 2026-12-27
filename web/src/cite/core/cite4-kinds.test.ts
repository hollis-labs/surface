import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createDefaultRefRegistry, createRefRegistry, detectRefs } from "./index.ts"
import { createSessionKind } from "./kinds/session.ts"
import { createTesseractKinds } from "./kinds/tesseract.ts"

// Fabricated references: a generated ULID naming no item, example namespaces and sessions.
const registry = createRefRegistry()
for (const k of [...createTesseractKinds(), createSessionKind()]) registry.register(k)
const found = (text: string) => detectRefs(text, registry).map((r) => [r.kind, r.canonical, r.raw])

describe("the Tesseract and session detectors", () => {
  it("are exported, not registered by default (the resolving module registers them)", () => {
    const defaults = createDefaultRefRegistry()
    for (const id of ["tesseract.item", "tesseract.key", "tether.session"]) assert.equal(defaults.has(id), false, id)
  })
  it("read a kind-qualified item and the handoff form", () => {
    assert.deepEqual(found("Policy tesseract.item:07ZZZZZZZZZZZZZZZZZZZZZZZ1 applies."), [
      ["tesseract.item", "07ZZZZZZZZZZZZZZZZZZZZZZZ1", "tesseract.item:07ZZZZZZZZZZZZZZZZZZZZZZZ1"],
    ])
    assert.deepEqual(found("Saved to workspace project/example/handoffs, key sample-handoff-2099-01-02."), [
      [
        "tesseract.key",
        "workspace@project/example/handoffs#sample-handoff-2099-01-02",
        "workspace project/example/handoffs, key sample-handoff-2099-01-02",
      ],
    ])
  })
  it("need a namespace root, and its scope id but for system", () => {
    assert.deepEqual(found("Not keys: org#41, project#12, notes/x#y; a key: system/memory/notes#k."), [
      ["tesseract.key", "system/memory/notes#k", "system/memory/notes#k"],
    ])
  })
  it("a canonical key read again is the same key: its domain and its whole span kept", () => {
    const [[, canonical]] = found("Saved to workspace project/example/handoffs, key sample-handoff.")
    assert.equal(canonical, "workspace@project/example/handoffs#sample-handoff")
    for (const text of [canonical, `tesseract:${canonical}`, `tesseract.key:${canonical}`, `(${canonical}).`]) {
      const [hit, ...more] = detectRefs(text, registry)
      assert.equal(more.length, 0, text)
      assert.equal(hit.kind, "tesseract.key", text)
      assert.equal(hit.canonical, canonical, text)
      assert.equal(hit.raw, text.replace(/^\(/, "").replace(/\)\.$/, ""), `${text}: the whole reference is the chip`)
    }
  })
  it("read the server's session prefixes, and no part of a backslash path", () => {
    assert.deepEqual(found("session:worker.mz0aaaa1bbbb2c, tether:session/sample-seat.mz0aaaa1bbbb3d"), [
      ["tether.session", "worker.mz0aaaa1bbbb2c", "session:worker.mz0aaaa1bbbb2c"],
      ["tether.session", "sample-seat.mz0aaaa1bbbb3d", "tether:session/sample-seat.mz0aaaa1bbbb3d"],
    ])
    assert.deepEqual(found("C:\\runs\\worker.mz0aaaa1bbbb2c and D:\\x\\sample-seat.mz0aaaa1bbbb3d\\out"), [])
  })
  it("read a session id standing alone, not in a file name or path", () => {
    assert.deepEqual(found("Ask worker.mz0aaaa1bbbb2c or tether.session:sample-seat.mz0aaaa1bbbb3d."), [
      ["tether.session", "worker.mz0aaaa1bbbb2c", "worker.mz0aaaa1bbbb2c"],
      ["tether.session", "sample-seat.mz0aaaa1bbbb3d", "tether.session:sample-seat.mz0aaaa1bbbb3d"],
    ])
    assert.deepEqual(found("example.mz0aaaa1bbbb2c.md, notes/worker.mz0aaaa1bbbb2c, worker.abcdefghijklmn"), [])
  })
})
