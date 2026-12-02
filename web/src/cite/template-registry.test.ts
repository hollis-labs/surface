import assert from "node:assert/strict"
import { test } from "node:test"
import { getCiteTemplate, installModuleCiteTemplates, registerCiteTemplate } from "./template-registry.ts"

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
