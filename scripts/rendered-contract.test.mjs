import assert from "node:assert/strict"
import test from "node:test"
import { compare, roleFaces } from "./rendered-contract.mjs"
const fixture = (sizes = ["13px"], issues = {}) => ({ sizes, faces: [...roleFaces], issues })
test("new fixtures allow approved roles but never defects or arbitrary type", () => {
  assert.deepEqual(compare({ new: fixture() }, {}, "test"), [])
  assert.deepEqual(compare({ new: fixture(["14px", "17px", "24px"]) }, {}, "test"), [])
  assert.equal(compare({ new: fixture(["15px"]) }, {}, "test").length, 1)
  assert.equal(compare({ new: fixture(["13px"], { clipped: 1 }) }, {}, "test").length, 1)
  assert.equal(compare({ new: { ...fixture(), faces: ["fantasy"] } }, {}, "test").length, 1)
})
test("legacy debt may shrink, and reverse comparison detects stale allowances", () => {
  const old = { old: fixture(["10.5px"], { clipped: 2 }) }
  const clean = { old: fixture() }
  assert.deepEqual(compare(clean, old, "test"), [])
  assert.equal(compare(old, clean, "stale").length, 2)
  assert.equal(compare({ old: fixture(["10.5px"], { clipped: 3 }) }, old, "test").length, 1)
})
