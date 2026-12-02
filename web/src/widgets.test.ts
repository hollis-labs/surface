import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { listStartWidgets, registerStartWidget } from "./sdk/widgets.ts"

const Dummy = () => null

describe("Start widget registry", () => {
  it("registers, orders, filters by installed modules, and cleans up", () => {
    const offB = registerStartWidget({ id: "notes.recent", module: "notes", order: 20, component: Dummy })
    const offA = registerStartWidget({ id: "ops.summary", module: "ops", order: 10, component: Dummy })
    const offCore = registerStartWidget({ id: "core.custom", order: 5, component: Dummy })

    try {
      assert.deepEqual(
        listStartWidgets().map((w) => w.id),
        ["core.custom", "ops.summary", "notes.recent"],
      )
      assert.deepEqual(
        listStartWidgets(["notes"]).map((w) => w.id),
        ["core.custom", "notes.recent"],
      )
      assert.deepEqual(
        listStartWidgets([]).map((w) => w.id),
        ["core.custom"],
      )
    } finally {
      offA()
      offB()
      offCore()
    }

    assert.equal(listStartWidgets().length, 0)
  })
})
