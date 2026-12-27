import assert from "node:assert/strict"
import { test } from "node:test"
import { citeActions, registerCiteAction } from "./actions.ts"

test("actions register in order; a same id replaces; removal is only its own", () => {
  const a = { id: "send", render: () => "a" }
  const b = { id: "context", render: () => "b" }
  const offA = registerCiteAction(a)
  const offB = registerCiteAction(b)
  assert.deepEqual(
    citeActions().map((x) => x.id),
    ["send", "context"],
  )
  const a2 = { id: "send", render: () => "a2" }
  const offA2 = registerCiteAction(a2)
  assert.deepEqual(
    citeActions().map((x) => x.render({} as never)),
    ["b", "a2"],
  )
  offA() // the replaced registration's removal does nothing now
  assert.equal(citeActions().length, 2)
  offA2()
  offB()
  assert.equal(citeActions().length, 0)
})
