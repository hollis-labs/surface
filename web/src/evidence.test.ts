import assert from "node:assert/strict"
import { test } from "node:test"
import {
  adoptCurrent,
  blockedView,
  blockers,
  changes,
  clock,
  type EvidenceRef,
  type EvidenceState,
  edit,
  emptyState,
  type Fresh,
  hasNewer,
  keepOriginal,
  keyOf,
  type Observation,
  observe,
  type Reading,
  remove,
  type Step,
  send,
  stage,
  visibleValidation,
} from "./sdk/evidence.ts"

// Two shapes exercise the model, the ones the first consumers use: a host reading that changes
// state, and an annotated capture whose chosen marks are part of the observation.
const host: EvidenceRef = { kind: "ops.host", id: "ops/relay/worker-02", title: "worker-02 · Relay #284" }
const hostA: Observation = {
  observationId: "ops/relay/worker-02@a",
  observedAt: "2026-12-12T14:30:00Z",
  label: "Restart pending",
  detail: { Running: "6bc91d0", Installed: "e35c812" },
}
const hostB: Observation = {
  observationId: "ops/relay/worker-02@b",
  observedAt: "2026-12-12T14:40:00Z",
  label: "Running #284",
  detail: { Running: "e35c812", Installed: "e35c812" },
}
const frame: EvidenceRef = { kind: "viewer.capture", id: "capture/frame-08", title: "Frame 08" }
const frameA: Observation = {
  observationId: "capture/frame-08@a",
  observedAt: "2026-12-12T14:30:00Z",
  label: "Pin set · header",
  detail: { Marks: ["pin-1"] },
  disclosures: ["Full original visible"],
}
const frameB: Observation = {
  observationId: "capture/frame-08@b",
  observedAt: "2026-12-12T14:40:00Z",
  label: "Pin moved · footer",
  detail: { Marks: ["pin-1"] },
  disclosures: ["Full original visible"],
}
const ok = (observation: Observation): Reading => ({ access: "available", observation })

// Readings taken at the moment of sending, one per staged entry.
const fresh = (s: EvidenceState, reading: Reading | ((key: string) => Reading)): Fresh =>
  new Map(s.entries.map((e) => [e.key, typeof reading === "function" ? reading(e.key) : reading]))
const run = (s: EvidenceState, ...steps: ((s: EvidenceState) => Step)[]) =>
  steps.reduce((acc, f) => f(acc.state), { state: s, say: "" } as Step)

test("staging the same observation twice keeps one entry and says nothing changed", () => {
  const once = stage(emptyState(), host, ok(hostA))
  const twice = stage(once.state, host, ok(hostA))
  assert.equal(twice.state.entries.length, 1)
  assert.equal(twice.state, once.state)
  assert.match(twice.say, /already staged/)
  assert.equal(twice.focus, undefined)
})

test("a later observation of a staged host stays distinguishable and changes nothing staged", () => {
  const s = stage(emptyState(), host, ok(hostA)).state
  const later = stage(s, host, ok(hostB))
  const e = later.state.entries[0]
  assert.equal(later.state.entries.length, 1)
  assert.equal(e.staged.observationId, hostA.observationId)
  assert.equal(e.draft.observationId, hostA.observationId)
  assert.equal(hasNewer(e), true)
  assert.match(later.say, /newer observation/)
  assert.match(later.say, /Keep original or Use current/)
})

test("the difference is explained in text and time", () => {
  const lines = changes(hostA, hostB)
  assert.deepEqual(lines, [
    "Restart pending → Running #284",
    "Observed 14:30 UTC → 14:40 UTC",
    "Running: 6bc91d0 → e35c812",
  ])
  assert.equal(clock("2026-12-12T14:30:00Z"), "14:30 UTC")
  assert.deepEqual(changes(hostA, hostA), [])
})

test("a missing field is reported as not recorded, never as an empty or zero value", () => {
  const bare: Observation = { observationId: "x@b", observedAt: hostB.observedAt, label: "Running #284" }
  assert.ok(changes(hostA, bare).includes("Running: 6bc91d0 → not recorded"))
})

test("Use current refreshes only the draft; the staged baseline and the user's wording stay", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = edit(s, "Please check the restart before noon.")
  s = stage(s, host, ok(hostB)).state
  const step = adoptCurrent(s, keyOf(host))
  const e = step.state.entries[0]
  assert.equal(e.draft.observationId, hostB.observationId)
  assert.equal(e.staged.observationId, hostA.observationId)
  assert.equal(step.state.text, "Please check the restart before noon.")
  assert.equal(step.focus, keyOf(host))
  assert.match(step.say, /staged observation from 14:30 UTC is kept/)
})

test("Keep original puts the draft back on the staged observation", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = stage(s, host, ok(hostB)).state
  s = adoptCurrent(s, keyOf(host)).state
  const back = keepOriginal(s, keyOf(host))
  assert.equal(back.state.entries[0].draft.observationId, hostA.observationId)
  assert.equal(back.focus, keyOf(host))
})

test("composed wording follows the draft until the user edits it, then it is theirs", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  assert.match(s.text, /Restart pending, 14:30 UTC/)
  s = stage(s, host, ok(hostB)).state
  s = adoptCurrent(s, keyOf(host)).state
  assert.match(s.text, /Running #284, 14:40 UTC/)
  s = edit(s, "Mine.")
  s = keepOriginal(s, keyOf(host)).state
  assert.equal(s.text, "Mine.")
  assert.equal(s.edited, true)
})

test("removing keeps the wording, moves focus to a neighbour, then to the tray", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = stage(s, frame, ok(frameA), ["pin-1"]).state
  s = edit(s, "Keep this wording.")
  const first = remove(s, keyOf(host))
  assert.equal(first.state.entries.length, 1)
  assert.equal(first.state.text, "Keep this wording.")
  assert.equal(first.focus, keyOf(frame))
  const last = remove(first.state, keyOf(frame))
  assert.equal(last.state.entries.length, 0)
  assert.equal(last.focus, "tray")
  assert.equal(last.state.text, "Keep this wording.")
  assert.match(first.say, /Your wording is kept\./)
  // Composed wording is not the user's: removing says nothing about keeping it.
  const composed = remove(stage(emptyState(), host, ok(hostA)).state, keyOf(host))
  assert.ok(!composed.say.includes("wording"))
})

test("the capture shape follows the same rules and keeps the chosen marks", () => {
  let s = stage(emptyState(), frame, ok(frameA), ["pin-1"]).state
  s = stage(s, frame, ok(frameB), ["pin-1"]).state
  assert.deepEqual(changes(frameA, frameB), ["Pin set · header → Pin moved · footer", "Observed 14:30 UTC → 14:40 UTC"])
  assert.deepEqual(s.entries[0].selection, ["pin-1"])
  const refreshed = adoptCurrent(s, keyOf(frame))
  assert.equal(refreshed.state.entries[0].draft.observationId, frameB.observationId)
  assert.equal(refreshed.state.entries[0].staged.observationId, frameA.observationId)
})

test("unavailable evidence is explained at staging and never staged", () => {
  const step = stage(emptyState(), host, { access: "revoked", reason: "Access was withdrawn." })
  assert.equal(step.state.entries.length, 0)
  assert.match(step.say, /Not staged\. worker-02 · Relay #284 is revoked\. Access was withdrawn\./)
})

test("evidence that becomes missing or revoked keeps the draft and blocks sending", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = edit(s, "Wording to keep.")
  const gone = observe(s, keyOf(host), { access: "revoked", reason: "Access was withdrawn." })
  assert.equal(gone.state.entries.length, 1)
  assert.equal(gone.state.entries[0].draft.observationId, hostA.observationId)
  assert.equal(gone.state.text, "Wording to keep.")
  assert.match(
    gone.say,
    /is revoked\. Its contents are hidden and it cannot be sent\. Your draft and wording are kept\./,
  )
  assert.ok(blockers(gone.state)[0].includes("revoked"))
  const sent = send(gone.state, fresh(gone.state, { access: "revoked", reason: "Access was withdrawn." }))
  assert.equal(sent.state.receipts.length, 0)
  assert.equal(sent.state.text, "Wording to keep.")
  assert.equal(sent.state.entries.length, 1)
  assert.match(sent.say, /Not sent\./)
  assert.equal(adoptCurrent(gone.state, keyOf(host)).state, gone.state)
  const missing = observe(s, keyOf(host), { access: "missing", reason: "No reading." })
  assert.ok(blockers(missing.state)[0].includes("missing"))
})

test("a send needs staged evidence and wording", () => {
  assert.deepEqual(blockers(emptyState()), ["Nothing is staged.", "Write a brief before sending."])
  const s = edit(stage(emptyState(), host, ok(hostA)).state, "  ")
  assert.deepEqual(blockers(s), ["Write a brief before sending."])
})

test("a simulated receipt is sealed apart from every later refresh", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = edit(s, "Check it.")
  const sent = send(s, fresh(s, ok(hostA)))
  assert.equal(sent.state.entries.length, 0)
  assert.equal(sent.state.text, "")
  assert.equal(sent.focus, "tray")
  assert.match(sent.say, /Nothing was delivered/)
  const receipt = sent.state.receipts[0]
  assert.equal(receipt.simulated, true)
  assert.equal(receipt.items[0].observation.observationId, hostA.observationId)
  // Stage the host again and refresh it twice: the receipt must not move.
  let next = stage(sent.state, host, ok(hostB)).state
  next = adoptCurrent(stage(next, host, ok(hostB)).state, keyOf(host)).state
  assert.equal(next.receipts[0], receipt)
  assert.equal(next.receipts[0].items[0].observation.label, "Restart pending")
  assert.throws(() => {
    ;(receipt.items[0].observation as { label: string }).label = "changed"
  }, TypeError)
  assert.throws(() => {
    ;(receipt.items[0].observation.detail as Record<string, string>).Running = "changed"
  }, TypeError)
})

test("a receipt carries only the contract's fields, so a private note cannot reach it", () => {
  const leaky = {
    ...hostA,
    privateNote: "Do not share this.",
    detail: { ...hostA.detail, nested: ["ok"] },
  } as Observation
  let s = stage(emptyState(), host, ok(leaky)).state
  s = edit(s, "Check it.")
  const receipt = send(s, fresh(s, ok(leaky))).state.receipts[0]
  const text = JSON.stringify(receipt)
  assert.ok(!text.includes("Do not share this."))
  assert.ok(!("privateNote" in receipt.items[0].observation))
  assert.deepEqual(Object.keys(receipt.items[0].observation).sort(), ["detail", "label", "observationId", "observedAt"])
})

test("recheck of an unchanged source says so and leaves everything alone", () => {
  const s = stage(emptyState(), host, ok(hostA)).state
  const step = observe(s, keyOf(host), ok(hostA))
  assert.match(step.say, /unchanged since 14:30 UTC/)
  assert.equal(step.state.entries[0].staged, s.entries[0].staged)
})

test("steps on evidence that is no longer staged are explained and change nothing", () => {
  const s = emptyState()
  for (const step of [adoptCurrent(s, "x"), keepOriginal(s, "x"), remove(s, "x"), observe(s, "x", ok(hostA))]) {
    assert.equal(step.state, s)
    assert.match(step.say, /no longer staged/)
  }
  assert.equal(run(s, (st) => stage(st, host, ok(hostA))).state.entries.length, 1)
})

const FIELDS = ["Restart pending", "6bc91d0", "e35c812", "14:30"]

test("a revocation between review and send blocks the receipt without a manual recheck", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = edit(s, "Keep this wording.")
  // The review opened here: nothing is blocked from what the tray has cached.
  assert.deepEqual(blockers(s), [])
  // Access is withdrawn afterwards. The tray's cache still says available; send must not trust it.
  const step = send(s, fresh(s, { access: "revoked", reason: "Access was withdrawn." }))
  assert.equal(step.state.receipts.length, 0)
  assert.equal(step.state.text, "Keep this wording.")
  assert.equal(step.state.entries[0].draft.observationId, hostA.observationId)
  assert.equal(step.state.entries[0].latest.access, "revoked")
  assert.match(step.say, /^Not sent\. worker-02 · Relay #284 is revoked\. Nothing was recorded\.$/)
  assert.equal(step.focus, undefined)
  // The same for a source that is missing.
  const lost = send(s, fresh(s, { access: "missing", reason: "No reading." }))
  assert.equal(lost.state.receipts.length, 0)
  assert.match(lost.say, /is missing\./)
})

test("send never trusts the cache: an entry with no fresh reading blocks without being changed", () => {
  const s = edit(stage(emptyState(), host, ok(hostA)).state, "Wording.")
  const step = send(s, new Map())
  assert.equal(step.state.receipts.length, 0)
  assert.equal(step.state.entries[0].latest.access, "available")
  assert.match(step.say, /was not re-checked/)
  assert.equal(send(emptyState(), new Map()).state.receipts.length, 0)
})

test("while blocked nothing of the observation is shown, announced or composed", () => {
  const s = stage(emptyState(), host, ok(hostA)).state
  assert.match(s.text, /Restart pending, 14:30 UTC/)
  for (const access of ["revoked", "missing"] as const) {
    const step = observe(s, keyOf(host), { access, reason: "Reason given by the host." })
    const view = blockedView(step.state.entries[0])
    assert.ok(view)
    const shown = JSON.stringify([view, step.say, step.state.text, blockers(step.state)])
    for (const f of FIELDS) assert.ok(!shown.includes(f), `${access} leaked ${f}`)
    // Composed wording names the entry and the gap only, and returns once it can be read again.
    assert.match(step.state.text, /worker-02 · Relay #284 \((revoked|missing), details hidden\)/)
    const back = observe(step.state, keyOf(host), ok(hostA))
    assert.match(back.state.text, /Restart pending, 14:30 UTC/)
  }
})

test("revoked and missing are told apart, and the host's own reason is kept", () => {
  const s = stage(emptyState(), host, ok(hostA)).state
  const revoked = blockedView(
    observe(s, keyOf(host), { access: "revoked", reason: "Policy changed." }).state.entries[0],
  )
  const missing = blockedView(observe(s, keyOf(host), { access: "missing", reason: "Probe empty." }).state.entries[0])
  assert.equal(revoked?.access, "revoked")
  assert.equal(missing?.access, "missing")
  assert.match(revoked?.why ?? "", /Access was withdrawn\. Policy changed\./)
  assert.match(missing?.why ?? "", /may come back\)\. Probe empty\./)
  assert.notEqual(revoked?.why, missing?.why)
  for (const v of [revoked, missing]) assert.match(v?.why ?? "", /draft and wording are kept/)
})

test("a user's own wording is never rewritten by a gap", () => {
  let s = edit(stage(emptyState(), host, ok(hostA)).state, "Mention Restart pending to the on-call.")
  s = observe(s, keyOf(host), { access: "revoked", reason: "x" }).state
  assert.equal(s.text, "Mention Restart pending to the on-call.")
})

test("a newer reading is never substituted at send time: the draft's own observation is recorded", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = edit(s, "Check it.")
  const step = send(s, fresh(s, ok(hostB)))
  const item = step.state.receipts[0].items[0]
  assert.equal(item.observation.observationId, hostA.observationId)
  assert.equal(item.observation.label, "Restart pending")
  assert.match(step.say, /1 had a newer reading; the observation in your draft was recorded/)
})

test("staging again after a gap clears it without touching the draft", () => {
  let s = stage(emptyState(), host, ok(hostA)).state
  s = observe(s, keyOf(host), { access: "revoked", reason: "x" }).state
  const again = stage(s, host, ok(hostA))
  assert.equal(again.state.entries[0].latest.access, "available")
  assert.equal(again.state.entries[0].draft.observationId, hostA.observationId)
  assert.match(again.say, /can be read again/)
})

test("validation stays quiet until someone tries to review or clears their own wording", () => {
  // An untouched tray, and a staged one with composed wording, show nothing.
  assert.equal(visibleValidation(emptyState(), false), "")
  assert.equal(visibleValidation(emptyState(), true), "")
  const staged = stage(emptyState(), host, ok(hostA)).state
  assert.equal(visibleValidation(staged, false), "")
  // Wording that was cleared by the system, not the user (nothing composed yet) is still not their error.
  assert.equal(visibleValidation({ ...staged, text: "" }, false), "")
  // The user clears their own wording: meaningful interaction.
  assert.equal(visibleValidation(edit(staged, ""), false), "Write a brief before sending.")
  // An attempt to review reports everything that stops it, including a gap.
  const gone = observe(edit(staged, "Words."), keyOf(host), { access: "revoked", reason: "x" }).state
  assert.equal(visibleValidation(gone, false), "")
  assert.match(visibleValidation(gone, true), /worker-02 · Relay #284 is revoked\./)
  // Ready to send: nothing to say even after an attempt.
  assert.equal(visibleValidation(edit(staged, "Words."), true), "")
})

const SEEN = "Entire original image is visible to the recipient"
const withSeen = (o: Observation): Observation => ({ ...o, disclosures: [SEEN] })

test("a disclosure is its own field: kept apart from the chosen detail, sealed, and carried to the receipt", () => {
  let s = stage(emptyState(), frame, ok(withSeen(frameA)), ["pin-1"]).state
  s = edit(s, "Look.")
  assert.deepEqual(s.entries[0].draft.disclosures, [SEEN])
  assert.ok(!JSON.stringify(s.entries[0].draft.detail).includes("Entire original"))
  const receipt = send(s, fresh(s, ok(withSeen(frameA)))).state.receipts[0]
  assert.deepEqual(receipt.items[0].observation.disclosures, [SEEN])
  assert.throws(() => {
    ;(receipt.items[0].observation.disclosures as string[]).push("x")
  }, TypeError)
})

test("a changed disclosure shows in the comparison, in its own words", () => {
  const a = withSeen(frameA)
  const b: Observation = { ...frameA, disclosures: ["A cropped region is visible to the recipient"] }
  assert.deepEqual(changes(a, b), [
    `Also visible removed: ${SEEN}`,
    "Also visible added: A cropped region is visible to the recipient",
  ])
})

test("while blocked a disclosure is hidden with everything else", () => {
  const s = stage(emptyState(), frame, ok(withSeen(frameA)), ["pin-1"]).state
  const gone = observe(s, keyOf(frame), { access: "revoked", reason: "x" })
  const shown = JSON.stringify([blockedView(gone.state.entries[0]), gone.say, gone.state.text, blockers(gone.state)])
  assert.ok(!shown.includes("original image"))
  assert.ok(!shown.includes("pin-1"))
})
