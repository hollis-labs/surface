import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { actionDestinations, isDrag, resolveNearby, stepNearby } from "./sdk/nearby-model.ts"

const targets = [
  { id: "nova", label: "Nova" },
  { id: "atlas", label: "Atlas", disabled: "Atlas is offline." },
  { id: "pad", label: "Drop Pad" },
]

describe("nearby chooser model", () => {
  it("treats a short press as a click and 5px of travel as a drag", () => {
    assert.equal(isDrag({ x: 0, y: 0 }, { x: 3, y: 3 }), false)
    assert.equal(isDrag({ x: 0, y: 0 }, { x: 3, y: 4 }), true)
  })

  it("resolves a choice against the targets offered at execution", () => {
    assert.deepEqual(resolveNearby(targets, "nova"), { target: targets[0] })
    assert.deepEqual(resolveNearby(targets, "atlas"), { rejected: "Atlas is offline." })
    assert.deepEqual(resolveNearby(targets.slice(1), "nova"), {
      rejected: "That destination is no longer available.",
    })
  })

  it("roves over enabled targets only, wrapping", () => {
    assert.equal(stepNearby(targets, -1, "Home"), 0)
    assert.equal(stepNearby(targets, -1, "End"), 2)
    assert.equal(stepNearby(targets, 0, "ArrowRight"), 2)
    assert.equal(stepNearby(targets, 2, "ArrowDown"), 0)
    assert.equal(stepNearby(targets, 0, "ArrowLeft"), 2)
    assert.equal(stepNearby(targets, 0, "a"), 0)
    assert.equal(stepNearby([{ id: "x", label: "X", disabled: "no" }], -1, "Home"), -1)
  })

  it("reads destinations from an object action's children and their when", () => {
    const obj = { kind: "cite.ref", id: "r1" }
    const action = {
      id: "route",
      label: "Route",
      children: [
        { id: "nova", label: "Nova", run: () => {} },
        { id: "hidden", label: "Hidden", when: () => false, run: () => {} },
      ],
    }
    assert.deepEqual(actionDestinations(action, obj), [{ id: "nova", label: "Nova" }])
  })
})
