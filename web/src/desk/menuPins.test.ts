import assert from "node:assert/strict"
import test from "node:test"
import { MENU_PINS, menuPins } from "./menuPins.ts"

test("the menu offers only pinned views the app serves", () => {
  // Studio mounts no usage, align or trackers module.
  const served = new Set(["surface.gallery", "surface.workflows", "notes"])
  assert.deepEqual(
    menuPins((v) => served.has(v)).map((p) => p.view),
    ["surface.gallery", "surface.workflows"],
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
