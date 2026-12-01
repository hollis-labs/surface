import assert from "node:assert/strict"
import { test } from "node:test"
import {
  anyGate,
  bulkApprovalAction,
  bulkExcluded,
  gateFacets,
  gateOf,
  isRequestCard,
  matchesGate,
} from "./request-contract.ts"

test("progress plans and notices do not count as unanswered requests", () => {
  for (const kind of ["plan", "progress", "info", "error"]) assert.equal(isRequestCard({ kind }), false)
  for (const kind of ["confirm", "approval", "choice", "prompt", "entity"]) assert.equal(isRequestCard({ kind }), true)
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
})

test("bulk approval requires explicit capability and preserves held, risk and per-card exclusions", () => {
  const action = { id: "approve", label: "Approve", primary: true, run: async () => {} }
  const item = {
    id: "fixture:1",
    title: "Fixture",
    agent: "Agent",
    ageText: "",
    category: "approval" as const,
    done: false,
    actions: [action],
    bulkAction: "approve",
  }
  assert.equal(bulkApprovalAction(item), action)
  assert.equal(bulkApprovalAction({ ...item, bulkAction: undefined }), undefined)
  assert.equal(bulkApprovalAction({ ...item, bulkAction: "missing" }), undefined)
  assert.equal(bulkApprovalAction({ ...item, done: true }), undefined)
  assert.equal(bulkApprovalAction({ ...item, held: true }), undefined)
  assert.equal(bulkApprovalAction({ ...item, category: "proposal" }), undefined)
  for (const risk of ["high", "critical"]) assert.equal(bulkApprovalAction({ ...item, risk }), undefined)
  assert.equal(bulkApprovalAction({ ...item, actions: [{ ...action, danger: true }] }), undefined)
  for (const card of [
    { kind: "approvals.review" },
    { kind: "approval", payload: { danger: true } },
    { kind: "approval", payload: { gate: { tier: "critical" } } },
  ])
    assert.equal(bulkApprovalAction({ ...item, card }), undefined)
})
