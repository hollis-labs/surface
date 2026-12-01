import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { check } from "./model-calls-check.mjs"

function tree(allow, files) {
  const d = mkdtempSync(join(tmpdir(), "mc-"))
  mkdirSync(join(d, "docs"))
  writeFileSync(join(d, "docs/model-calls.md"), "```model-call-allowlist\n" + allow.join("\n") + "\n```\n")
  for (const [p, body] of Object.entries(files)) writeFileSync(join(d, p), body)
  return d
}

test("allowed match passes", () => {
  assert.deepEqual(check(tree(["a.go"], { "a.go": "x := decide.NewJEVClient(u, t)\n" })), [])
})
test("unlisted match fails with file:line", () => {
  const p = check(tree([], { "b.go": "package b\nx := h.Agent().Gateway(ctx)\n" }))
  assert.match(p[0], /^b\.go:2:/)
})
test("test files are ignored", () => {
  assert.deepEqual(check(tree([], { "b_test.go": "decide.NewJEVClient" })), [])
})
test("stale entry fails", () => {
  assert.match(check(tree(["a.go"], { "a.go": "package a\n" }))[0], /^a\.go: .*stale/)
})
