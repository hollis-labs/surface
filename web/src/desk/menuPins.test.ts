import assert from "node:assert/strict"
import test from "node:test"
import { MENU_PINS, menuPins } from "./menuPins.ts"

test("the menu offers only pinned views the app serves", () => {
  // Extra app views do not become page-owned pins.
  const served = new Set(["surface.gallery", "fixture.extra"])
  assert.deepEqual(
    menuPins((v) => served.has(v)).map((p) => p.view),
    ["surface.gallery"],
  )
})

test("an app serving every pinned view shows them all, in order", () => {
  assert.deepEqual(
    menuPins(() => true),
    MENU_PINS,
  )
  assert.deepEqual(
    menuPins(() => false),
    [],
  )
})
