import assert from "node:assert/strict"
import { test } from "node:test"
import { familyOf } from "./family.ts"

test("each kind falls in its family by id", () => {
  const cases: Array<[string, string]> = [
    ["url", "ref"],
    ["artifact", "ref"],
    ["artifact.preview", "ref"],
    ["torque.task", "task"],
    ["torque.epic", "task"],
    ["ops.workstream", "task"],
    ["forge.pr", "forge"],
    ["forge.commit", "forge"],
    ["path", "file"],
    ["path.relative", "file"],
    ["files.file", "file"],
    ["tesseract.item", "knowledge"],
    ["tesseract.key", "knowledge"],
    ["registry.record", "knowledge"],
    ["caster.doc", "knowledge"],
    ["tether.agent", "agent"],
    ["tether.session", "agent"],
    ["tether.message", "agent"],
    ["something.else", "ref"],
    ["pathology", "ref"],
  ]
  for (const [kind, family] of cases) assert.equal(familyOf(kind), family, kind)
})

test("a kind's own family wins", () => {
  assert.equal(familyOf("url", { family: "file" }), "file")
})
