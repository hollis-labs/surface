import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { isRequestCard } from "./request-contract.ts"

test("progress plans and notices do not count as unanswered requests", () => {
  for (const kind of ["plan", "progress", "info", "error"]) assert.equal(isRequestCard({ kind }), false)
  for (const kind of ["confirm", "approval", "choice", "prompt", "entity"]) assert.equal(isRequestCard({ kind }), true)
})

test("Requests delegates card decisions to CardView, retaining registry risk confirmation", () => {
  const requests = readFileSync(new URL("./RequestsWindow.tsx", import.meta.url), "utf8")
  assert.match(requests, /return <CardView card=\{item.card\}/)
  assert.doesNotMatch(requests, /decisions:\s*\[/)
  assert.match(requests, /if \(item.done \|\| item.card\) return null/)
  assert.match(requests, /call<ServerAlignProposal\[\]>/)
  assert.doesNotMatch(requests, /decision: "request_changes"|decideProposal\("approve"|decideProposal\("park"/)
})
