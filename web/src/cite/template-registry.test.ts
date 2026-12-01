import assert from "node:assert/strict"
import { test } from "node:test"
import { workstreamTemplate } from "../../../modules/ops/web/cite.ts"
import { workItemTemplate } from "../../../modules/work/web/cite.ts"
import { getCiteTemplate, installModuleCiteTemplates, registerCiteTemplate } from "./template-registry.ts"

test("only selected modules contribute templates, with the existing preview behavior", () => {
  assert.equal(getCiteTemplate("ops.workstream"), undefined)
  const remove = installModuleCiteTemplates({ ops: { citeTemplates: { "ops.workstream": workstreamTemplate } } })
  try {
    assert.equal(getCiteTemplate("work.item"), undefined)
    const result = getCiteTemplate("ops.workstream")?.(
      { kind: "ops.workstream", canonical: "ws_1" },
      {
        title: "Example",
        fields: [
          { label: "Units", value: "2/4" },
          { label: "Stage", value: "Build" },
        ],
      },
    )
    assert.equal(result?.lead, "Build")
    assert.deepEqual(result?.visual, { type: "meter", value: 2, max: 4, label: "2 of 4 units complete", tone: "info" })
  } finally {
    remove()
  }
  assert.equal(getCiteTemplate("ops.workstream"), undefined)
  const work = workItemTemplate(
    { kind: "work.item", canonical: "one" },
    {
      title: "Draft",
      status: { label: "Review", tone: "warning" },
      fields: [{ label: "Words", value: "120" }],
    },
  )
  assert.deepEqual(work.visual, { type: "state", label: "Review", detail: "120 words", tone: "warning" })
})

test("duplicate ownership is rejected before any templates are installed", () => {
  assert.throws(
    () =>
      installModuleCiteTemplates({
        first: { citeTemplates: { example: () => ({ lead: "first" }) } },
        second: { citeTemplates: { example: () => ({ lead: "second" }) } },
      }),
    /declared by both first and second/,
  )
  assert.equal(getCiteTemplate("example"), undefined)
})

test("cleanup restores earlier templates and tolerates remounts and out-of-order cleanup", () => {
  const base = () => ({ lead: "base" })
  const custom = () => ({ lead: "custom" })
  const removeBase = registerCiteTemplate("example", base)
  const remove = installModuleCiteTemplates({ custom: { citeTemplates: { example: custom } } })
  assert.equal(getCiteTemplate("example"), custom)
  remove()
  remove()
  assert.equal(getCiteTemplate("example"), base)
  const remount = registerCiteTemplate("example", custom)
  removeBase()
  assert.equal(getCiteTemplate("example"), custom)
  remount()
  assert.equal(getCiteTemplate("example"), undefined)
})
