import assert from "node:assert/strict"
import test from "node:test"
import { combineCanvasInsets } from "./canvas-insets.ts"

test("an empty shell reserves no canvas space", () => {
  assert.deepEqual(combineCanvasInsets([]), { top: 0, right: 0, bottom: 0, left: 0 })
})

test("shared strips combine by edge maximum regardless of registration order", () => {
  const pads = [{ right: 312 }, { right: 100, bottom: 202 }, { left: 80, top: 10 }]
  const expected = { top: 10, right: 312, bottom: 202, left: 80 }
  assert.deepEqual(combineCanvasInsets(pads), expected)
  assert.deepEqual(combineCanvasInsets(pads.reverse()), expected)
  assert.deepEqual(combineCanvasInsets([{ right: -1, top: Infinity, bottom: NaN }]), {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  })
})
