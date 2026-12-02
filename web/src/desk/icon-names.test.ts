import assert from "node:assert/strict"
import test from "node:test"
import { missingIcons } from "../../../scripts/icon-names.mjs"

test("every core <Icon name> is a lucide icon", () => {
  assert.deepEqual(missingIcons(new URL("../../../", import.meta.url).pathname, ["web/src"]), [])
})
