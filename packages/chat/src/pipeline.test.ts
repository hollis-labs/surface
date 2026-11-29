import assert from "node:assert/strict"
import { test } from "node:test"
import { until } from "../test/fake-host.ts"
import { createDecisionStore } from "./decision-store.ts"
import type { DecisionSummary, Decisions, Event, Feedback } from "./pipeline.gen.ts"
import { type DecisionQuery, type PipelineApi, pipelineApi } from "./pipeline.ts"

const scope = { seat: "seat", session: "session", conversation: "conversation" }
const at = "2026-01-01T00:00:00Z"
const decision = (overrides: Partial<DecisionSummary> = {}): DecisionSummary => ({
  schema: "pipeline.decision/1",
  id: "decision",
  sequence: 11,
  observed_at: at,
  created_at: at,
  mode: "shadow",
  seat: scope.seat,
  session: scope.session,
  conversation_id: scope.conversation,
  run_id: "run",
  source_run_id: null,
  correlation: "run",
  subject: { kind: "message", key: "message" },
  message_id: "message",
  part_ids: ["first", "last"],
  completeness: "complete",
  output: { excerpt: "Done", chars: 4, sha256: "hash", tool_calls: 0, kind_hint: "assistant_text" },
  classified: [],
  confidence: 1,
  gating_facet: "kind",
  context: {
    snapshot_id: "snapshot",
    name: "",
    why: "default",
    scope: { kind: "default" },
    required_revision: 1,
    stale: false,
  },
  policy: { revision: 1, digest: "digest", layer: "default", rule: "", why: "" },
  would_do: { action: "now", transform: "none", topic: "", release: "" },
  applied: null,
  must_surface: false,
  must_surface_reasons: [],
  basis: { classifier: "rules/1", delivery: "desk", steer: "steer" },
  feedback_count: 0,
  ...overrides,
})
const page = (decisions: DecisionSummary[] = [], head = 10): Decisions => ({
  schema: "pipeline.decisions/1",
  decisions,
  head,
  next_before: 0,
  has_more: false,
})
const event = (seq: number, payload: Partial<Event>): Event => ({
  schema: "pipeline.event/1",
  at,
  seq,
  type: "decision.created",
  ...payload,
})
const feedback: Feedback = {
  schema: "pipeline.feedback/1",
  id: "feedback",
  decision_id: "decision",
  at,
  actor: "owner",
  verdict: "wrong",
  reasons: [],
  corrected: {},
  comment: "",
  scope: "log-only",
  replayed: false,
}
const hold = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve()
    else signal.addEventListener("abort", () => resolve(), { once: true })
  })
function fixture() {
  let emit: (e: Event) => void = () => {
    throw new Error("No stream")
  }
  const cursors: number[] = []
  const requests: DecisionQuery[] = []
  const api: PipelineApi = {
    list: async (query) => {
      requests.push(query)
      return page()
    },
    follow: async (after, onEvent, signal) => {
      cursors.push(after)
      emit = onEvent
      await hold(signal)
    },
    detail: async () => ({ decision: decision(), feedback: [], candidates: [] }),
    feedback: async () => feedback,
  }
  const store = createDecisionStore({ scope, api, retryDelay: async () => {}, attempts: 2 })
  return { api, store, cursors, requests, emit: (e: Event) => emit(e) }
}

test("late decisions join exact messages separately, with hello not skipping replay", async (t) => {
  const f = fixture()
  t.after(() => f.store.dispose())
  await f.store.start()
  assert.deepEqual(f.cursors, [10])
  f.emit(
    event(99, { type: "hello", hello: { head: 99, instance: "one", policy_revision: 1, policy_digest: "digest" } }),
  )
  assert.equal(f.store.get().cursor, 10)
  f.emit(event(11, { decision: decision() }))
  f.emit(event(11, { decision: decision() }))
  f.emit(event(12, { decision: decision({ id: "other-run", run_id: "other" }) }))
  f.emit(event(13, { decision: decision({ id: "other-session", session: "other" }) }))
  f.emit(event(14, { decision: decision({ id: "other-conversation", conversation_id: "other" }) }))
  f.emit(
    event(15, {
      decision: decision({ id: "recovered", run_id: null, correlation: "recovered", message_id: "recovered-message" }),
    }),
  )
  f.emit(event(16, { decision: decision({ id: "card", subject: { kind: "card", key: "call" } }) }))
  assert.deepEqual(
    f.store.forMessage("run", "message").map((d) => d.id),
    ["decision"],
  )
  assert.deepEqual(
    f.store.forMessage("other", "message").map((d) => d.id),
    ["other-run"],
  )
  assert.deepEqual(
    f.store.forMessage("recovery-run", "recovered-message").map((d) => d.id),
    ["recovered"],
  )
  assert.equal(f.store.get().decisions.card?.subject.kind, "card", "non-message subjects stay in the pipeline log")
  assert.equal(f.store.get().cursor, 16)
})

test("feedback replay is deduplicated without changing the decision's policy", async (t) => {
  const f = fixture()
  f.api.list = async () => page([decision({ feedback_count: 1, last_verdict: "right" })])
  t.after(() => f.store.dispose())
  await f.store.start()
  f.emit(event(11, { type: "feedback.recorded", feedback }))
  f.emit(event(12, { type: "feedback.recorded", feedback: { ...feedback, replayed: true } }))
  assert.equal(f.store.get().decisions.decision?.feedback_count, 2)
  assert.equal(f.store.get().decisions.decision?.last_verdict, "wrong")
  assert.deepEqual(f.store.get().decisions.decision?.policy, decision().policy)
  assert.equal(Object.keys(f.store.get().feedback).length, 1)
})

test("retention refetches before following the new head; reconnect resumes the last event", async (t) => {
  const f = fixture()
  let lists = 0
  f.api.list = async () =>
    ++lists === 1 ? page([decision({ id: "expired" })]) : page([decision({ id: "retained" })], 100)
  f.api.follow = async (after, onEvent, signal) => {
    f.cursors.push(after)
    if (f.cursors.length === 1) onEvent(event(0, { type: "gap", reason: "retention", from: 10, to: 80 }))
    else if (f.cursors.length === 2) {
      onEvent(event(101, { decision: decision() }))
      throw new Error("disconnect")
    } else await hold(signal)
  }
  t.after(() => f.store.dispose())
  await f.store.start()
  await until(() => f.cursors.length === 3)
  assert.deepEqual(f.cursors, [10, 100, 101])
  assert.equal(f.store.get().decisions.expired, undefined)
  assert.ok(f.store.get().decisions.retained)
})

test("instance replacement refetches even when the new host head is higher", async (t) => {
  const f = fixture()
  let lists = 0
  f.api.list = async () => page([], ++lists === 1 ? 10 : 200)
  f.api.follow = async (after, onEvent, signal) => {
    f.cursors.push(after)
    if (f.cursors.length === 1) {
      onEvent(event(0, { type: "hello", hello: { head: 10, instance: "one", policy_revision: 1, policy_digest: "a" } }))
      throw new Error("restart")
    }
    if (f.cursors.length === 2)
      onEvent(
        event(0, { type: "hello", hello: { head: 200, instance: "two", policy_revision: 1, policy_digest: "a" } }),
      )
    await hold(signal)
  }
  t.after(() => f.store.dispose())
  await f.store.start()
  await until(() => f.cursors.length === 3)
  assert.deepEqual(f.cursors, [10, 10, 200])
})

test("blocked SSE falls back only on completion and focus; repeated completion does not refetch", async (t) => {
  const f = fixture()
  f.api.follow = async () => {
    throw new Error("SSE blocked")
  }
  t.after(() => f.store.dispose())
  await f.store.start()
  await until(() => f.store.get().transport === "fallback")
  const completion = { conversationId: scope.conversation, runId: "run", messageId: "message", endedAt: 1000 }
  await f.store.messageEnded(completion)
  await f.store.messageEnded({ ...completion, endedAt: 9000 })
  await f.store.messageEnded({ ...completion, conversationId: "elsewhere" })
  assert.deepEqual(
    f.requests.map((q) => q.message),
    [undefined, ["message"]],
  )
  await f.store.focus()
  assert.equal(f.requests.length, 3)
  assert.deepEqual(f.requests[2].message, ["message"])
  assert.equal(f.store.get().cursor, 10, "filtered fallback reads never move the SSE cursor")
  f.store.dispose()
  await f.store.focus()
  assert.equal(f.requests.length, 3)
})

test("late older-page response cannot regress a newer feedback summary", async (t) => {
  const f = fixture()
  let resolve!: (value: Decisions) => void
  f.api.list = async (q) =>
    q.before
      ? new Promise((r) => {
          resolve = r
        })
      : { ...page([decision()]), has_more: true, next_before: 9 }
  t.after(() => f.store.dispose())
  await f.store.start()
  const pending = f.store.loadOlder()
  f.emit(event(11, { type: "feedback.recorded", feedback }))
  resolve(page([decision()], 10))
  await pending
  assert.equal(f.store.get().decisions.decision?.feedback_count, 1)
  assert.equal(f.store.get().decisions.decision?.last_verdict, "wrong")
})

test("SSE parser handles split CRLF and multiline data and cancels on consumer recovery", async () => {
  const payload = event(11, { decision: decision() })
  const json = JSON.stringify(payload)
  const cut = json.indexOf(',"decision"')
  const wire = `: keepalive\r\n\r\nid: 11\r\nevent: pipeline.event\r\ndata: ${json.slice(0, cut + 1)}\r\ndata: ${json.slice(cut + 1)}\r\n\r\n`
  let cancelled = false
  const seen: Event[] = []
  const encoder = new TextEncoder()
  const api = pipelineApi({
    fetch: async (_url, init) => {
      assert.equal(init?.headers && new Headers(init.headers).get("Accept"), "text/event-stream")
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const c of wire) controller.enqueue(encoder.encode(c))
          },
          cancel() {
            cancelled = true
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    },
  })
  const recovery = new Error("refetch")
  await assert.rejects(
    api.follow(
      10,
      (e) => {
        seen.push(e)
        throw recovery
      },
      new AbortController().signal,
    ),
    recovery,
  )
  assert.deepEqual(seen, [payload])
  assert.equal(cancelled, true)
})

test("feedback uses only the log endpoint and preserves the caller's idempotency key", async () => {
  let url = ""
  let sent: unknown
  const api = pipelineApi({
    fetch: async (input, init) => {
      url = String(input)
      sent = JSON.parse(String(init?.body))
      return Response.json(feedback, { status: 201 })
    },
  })
  const request = {
    client_request_id: "retry-same-key",
    verdict: "wrong" as const,
    reasons: [],
    corrected: {},
    comment: "",
    scope: "log-only" as const,
  }
  assert.deepEqual(await api.feedback("decision/with slash", request), feedback)
  assert.equal(url, "/api/m/chat/h/decisions/decision%2Fwith%20slash/feedback")
  assert.deepEqual(sent, request)
})
