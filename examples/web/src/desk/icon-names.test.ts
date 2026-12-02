import assert from "node:assert/strict"
import test from "node:test"
import { missingIcons } from "../../../../scripts/icon-names.mjs"
import { collectionDirectory } from "../../sources.mjs"

test("every collection <Icon name> is a lucide icon", () => {
  assert.deepEqual(missingIcons(collectionDirectory(), ["modules"]), [])
})
