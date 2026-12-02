import assert from "node:assert/strict"
import { test } from "node:test"
import { workstreamTemplate } from "@collection/ops/web/cite.ts"
import { workItemTemplate } from "@collection/work/web/cite.ts"
import { getCiteTemplate, installModuleCiteTemplates } from "../../../../web/src/cite/template-registry.ts"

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
