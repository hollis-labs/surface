import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { anyGate, bulkExcluded, gateFacets, gateOf, isRequestCard, matchesGate } from "./request-contract.ts"

test("progress plans and notices do not count as unanswered requests", () => {
  for (const kind of ["plan", "progress", "info", "error"]) assert.equal(isRequestCard({ kind }), false)
  for (const kind of ["confirm", "approval", "choice", "prompt", "entity"]) assert.equal(isRequestCard({ kind }), true)
})

test("Requests delegates card decisions to CardView, retaining registry risk confirmation", () => {
  const requests = readFileSync(new URL("./RequestsWindow.tsx", import.meta.url), "utf8")
  assert.match(requests, /<BoundedCard>\s*<CardView card=\{item.card\} \/>/)
  assert.doesNotMatch(requests, /decisions:\s*\[/)
  assert.match(requests, /if \(item.done \|\| item.card\) return null/)
  assert.match(requests, /call<ServerAlignProposal\[\]>/)
  assert.doesNotMatch(requests, /decision: "request_changes"|decideProposal\("approve"|decideProposal\("park"/)
})

test("Gatecrasher approvals filter by tier, source and kind from payload.gate", () => {
  const review = {
    kind: "approvals.review",
    payload: { gate: { tier: "elevated", source: "registry", kind: "review" } },
  }
  const grant = {
    kind: "approval",
    payload: { gate: { tier: "critical", source: "warden", kind: "credential_grant" } },
  }
  const other = { kind: "approval", payload: {} }
  assert.deepEqual(gateOf(review), { tier: "elevated", source: "registry", kind: "review" })
  assert.equal(gateOf(other), undefined)
  assert.deepEqual(gateFacets([review, grant, other, undefined]), {
    tier: ["elevated", "critical"],
    source: ["registry", "warden"],
    kind: ["credential_grant", "review"],
  })
  assert.equal(matchesGate(other, anyGate), true)
  assert.equal(matchesGate(other, { ...anyGate, tier: "critical" }), false)
  assert.equal(matchesGate(grant, { ...anyGate, tier: "critical" }), true)
  assert.equal(matchesGate(review, { tier: "elevated", source: "registry", kind: "credential_grant" }), false)
})

test("Approve all never answers a review batch or a critical Gatecrasher approval", () => {
  assert.equal(bulkExcluded({ kind: "approvals.review" }), true)
  assert.equal(bulkExcluded({ kind: "approval", payload: { gate: { tier: "critical" } } }), true)
  assert.equal(bulkExcluded({ kind: "approval", payload: { gate: { tier: "elevated" } } }), false)
  assert.equal(bulkExcluded(undefined), false)
  const requests = readFileSync(new URL("./RequestsWindow.tsx", import.meta.url), "utf8")
  assert.match(requests, /bulkExcluded\(i\.card\)/)
})
