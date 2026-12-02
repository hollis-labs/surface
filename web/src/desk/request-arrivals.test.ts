import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { EMPTY_ARRIVAL_STATE, reconcileRequestArrivals, revealRequestArrivals } from "./request-arrivals.ts"

describe("reconcileRequestArrivals (DR-024)", () => {
  it("shows all initial waiting requests immediately once loading finishes", () => {
    const s1 = reconcileRequestArrivals(EMPTY_ARRIVAL_STATE, ["r1", "r2"], { loading: true, hasSelection: false })
    assert.equal(s1.initialized, false)

    const s2 = reconcileRequestArrivals(s1, ["r1", "r2"], { loading: false, hasSelection: true })
    assert.equal(s2.initialized, true)
    assert.deepEqual([...s2.knownIds], ["r1", "r2"])
    assert.equal(s2.heldIds.size, 0)
  })

  it("holds newly arriving requests instead of prepending while the user is working", () => {
    const initial = reconcileRequestArrivals(EMPTY_ARRIVAL_STATE, ["r1", "r2"], { loading: false, hasSelection: true })
    const afterArrival = reconcileRequestArrivals(initial, ["r3", "r1", "r2"], { loading: false, hasSelection: true })
    assert.deepEqual([...afterArrival.knownIds], ["r1", "r2"])
    assert.deepEqual([...afterArrival.heldIds], ["r3"])

    const revealed = revealRequestArrivals(afterArrival)
    assert.deepEqual([...revealed.knownIds].sort(), ["r1", "r2", "r3"])
    assert.equal(revealed.heldIds.size, 0)
  })

  it("prunes answered held arrivals and reveals held items if all visible items finish", () => {
    const s1 = reconcileRequestArrivals(EMPTY_ARRIVAL_STATE, ["r1"], { loading: false, hasSelection: true })
    const s2 = reconcileRequestArrivals(s1, ["r2", "r3", "r1"], { loading: false, hasSelection: true })
    assert.deepEqual([...s2.heldIds], ["r2", "r3"])

    // r3 answered elsewhere while held
    const s3 = reconcileRequestArrivals(s2, ["r2", "r1"], { loading: false, hasSelection: true })
    assert.deepEqual([...s3.heldIds], ["r2"])

    // r1 finishes -> r2 surfaces automatically rather than showing an empty list
    const s4 = reconcileRequestArrivals(s3, ["r2"], { loading: false, hasSelection: true })
    assert.deepEqual([...s4.knownIds], ["r2"])
    assert.equal(s4.heldIds.size, 0)
  })
})
