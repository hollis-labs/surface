import assert from "node:assert/strict"
import { test } from "node:test"
import type { ConversationApi } from "./conversation.ts"
import { createConversationStore } from "./conversation-store.ts"
import { HostError, type StreamEvent } from "./stream.ts"

const now = (flush: () => void) => flush()

/**
 * A wire whose stream the test writes by hand, so the order of a turn's acceptance and its
 * run's first event is the test's to choose (a real host may answer either way round).
 */
function wire(submit: (turn: { text: string; request_id: string }) => Promise<{ run_id: string; cursor: number }>) {
  let onEvent: (ev: StreamEvent) => void = () => {}
  let seq = 0
  const submitted: string[] = []
  const requests: string[] = []
  const api = {
    open: async () => ({ conversation_id: "c1", head: 0 }),
    attach: async () => ({ attachment_id: "a1", head: 0 }),
    detach: async () => undefined,
    history: async () => {
      throw new HostError(404, "no history")
    },
    follow: (_id: string, _a: string, _start: unknown, fn: (ev: StreamEvent) => void, signal: AbortSignal) => {
      onEvent = fn
      return new Promise<void>((done) => signal.addEventListener("abort", () => done()))
    },
    submit: (_id: string, turn: { text: string; request_id: string }) => {
      submitted.push(turn.text)
      requests.push(turn.request_id)
      return submit(turn)
    },
  } as unknown as ConversationApi
  const emit = (events: Omit<StreamEvent, "seq">[]) => {
    for (const ev of events) onEvent({ ...ev, seq: ++seq } as StreamEvent)
  }
  const store = createConversationStore({ agent: "desk", api, schedule: now, historyRuns: 0 })
  return { store, emit, submitted, requests }
}

const userTurn = (run: string, text: string, request = ""): Omit<StreamEvent, "seq">[] => [
  { verb: "run.start", run_id: run },
  { verb: "message.start", run_id: run, role: "user", message_id: `${run}-u`, meta: { request_id: request } },
  { verb: "part.start", run_id: run, part_id: `${run}-u1`, kind: "text" },
  { verb: "part.end", run_id: run, part_id: `${run}-u1`, final: { text } },
  { verb: "message.end", run_id: run, message_id: `${run}-u` },
]

test("the page is busy from a turn's acceptance: a second message in the gap is held, never refused", async () => {
  const w = wire(async () => ({ run_id: "r1", cursor: 1 }))
  await w.store.start()
  assert.deepEqual(await w.store.trySend("one"), { ok: true, run: "r1" })
  // The host has answered 202 and said nothing on the stream yet.
  assert.equal(w.store.get().run, "r1", "busy at once")
  assert.deepEqual(await w.store.trySend("two"), { ok: false, reason: "running", message: "" })
  assert.equal(await w.store.send("two"), false)
  assert.deepEqual(w.submitted, ["one"], "the second message never reached the host")
  assert.equal(w.store.get().error, "", "no error is shown")
  // The run's own start, when it comes, changes nothing more.
  w.emit(userTurn("r1", "one", w.requests[0]))
  assert.equal(w.store.get().run, "r1")
  assert.equal(w.store.get().ids.filter((id) => w.store.get().items[id]?.kind === "user").length, 1)
  w.emit([{ verb: "run.finish", run_id: "r1" }])
  assert.equal(w.store.get().run, null)
  w.store.dispose()
})

test("a run that started and ended before its acceptance arrived is not marked as going", async () => {
  let emitLater: () => void = () => {}
  const w = wire(async () => {
    emitLater()
    return { run_id: "r1", cursor: 6 }
  })
  emitLater = () => w.emit([...userTurn("r1", "quick"), { verb: "run.finish", run_id: "r1" }])
  await w.store.start()
  assert.equal(await w.store.send("quick"), true)
  assert.equal(w.store.get().run, null, "the page is free: the run is over")
  w.store.dispose()
})

test("a run already followed is kept when its acceptance arrives late", async () => {
  let emitLater: () => void = () => {}
  const w = wire(async () => {
    emitLater()
    return { run_id: "r1", cursor: 5 }
  })
  emitLater = () => w.emit([...userTurn("r1", "x"), { verb: "message.start", run_id: "r1", role: "assistant" }])
  await w.store.start()
  await w.store.send("x")
  assert.equal(w.store.get().run, "r1")
  assert.equal(w.store.get().messageId, null)
  w.store.dispose()
})

test("trySend says why a message was not sent; send still answers true or false", async () => {
  let fail: unknown
  const w = wire(async () => {
    throw fail
  })
  assert.deepEqual(await w.store.trySend("before start"), { ok: false, reason: "connecting", message: "" })
  await w.store.start()
  assert.deepEqual(await w.store.trySend("   "), { ok: false, reason: "empty", message: "" })

  const cases: [unknown, string, boolean][] = [
    [new HostError(403, "another attachment holds the input", "lease_required"), "elsewhere", true],
    [new HostError(409, "a run is going", "run_active"), "busy", false],
    [new HostError(502, "dial tcp: connection refused", "seat_host_unreachable"), "unreachable", false],
    [new HostError(503, "unavailable"), "unreachable", false],
    [new TypeError("Failed to fetch"), "unreachable", false],
    [new HostError(400, "text is too long"), "refused", false],
  ]
  for (const [err, reason, errorWhenQueued] of cases) {
    fail = err
    const plain = await w.store.trySend("hello")
    assert.equal(plain.ok, false)
    assert.equal(!plain.ok && plain.reason, reason, `${reason}: the reason`)
    assert.notEqual(w.store.get().error, "", `${reason}: a plain send shows the error in the thread`)
    const queued = await w.store.trySend("hello", { queued: true })
    assert.equal(!queued.ok && queued.reason, reason)
    // A queue explains these beside itself; another window having the input keeps its Take over.
    assert.equal(w.store.get().error !== "", errorWhenQueued, `${reason}: error with a queued send`)
    assert.equal(await w.store.send("hello"), false)
    assert.equal(w.store.get().ids.length, 0, `${reason}: the refused message is taken back`)
  }
  fail = new HostError(403, "x")
  assert.match(w.store.get().error, /./)
  const elsewhere = await w.store.trySend("again", { queued: true })
  assert.deepEqual(elsewhere, {
    ok: false,
    reason: "elsewhere",
    message: "Another window has the input. Take over to type here.",
  })
  assert.match(w.store.get().error, /Take over/)
  w.store.dispose()
})

test("a page that could not reach the host says so when asked to send", async () => {
  const api = {
    open: async () => {
      throw new TypeError("Failed to fetch")
    },
    detach: async () => undefined,
  } as unknown as ConversationApi
  const store = createConversationStore({ agent: "desk", api, schedule: now, historyRuns: 0 })
  await store.start()
  const r = await store.trySend("hello")
  assert.equal(!r.ok && r.reason, "unreachable")
  store.dispose()
})
