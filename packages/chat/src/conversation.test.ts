import assert from "node:assert/strict"
import { test } from "node:test"
import { fakeHost, says, until } from "../test/fake-host.ts"
import { reduceConversation } from "./conversation-reduce.ts"
import { type CompletedMessage, createConversationStore } from "./conversation-store.ts"
import { type ChatItem, type ChatState, initialState, lastMessageText } from "./reduce.ts"
import type { StreamEvent } from "./stream.ts"

const now = (flush: () => void) => flush()
const open = (host: ReturnType<typeof fakeHost>, more: Record<string, unknown> = {}) =>
  createConversationStore({ agent: "desk", fetch: host.fetch, schedule: now, ...more })

/** What a person would read: each item's kind and words, in order. */
const shown = (s: ChatState) =>
  s.ids.map((id) => {
    const it = s.items[id] as ChatItem
    if (it.kind === "user") return `user: ${it.auto ? `[${it.auto}]` : it.text}`
    if (it.kind === "text") return `agent: ${it.text}${it.streaming ? "…" : ""}`
    if (it.kind === "tool") return `tool ${it.name}: ${it.status}${it.result ? ` (${it.result})` : ""}`
    if (it.kind === "thinking") return `thinking: ${it.text}`
    return `note: ${it.text}`
  })

test("a turn streams from the conversation, and the sender's message is not shown twice", async () => {
  const host = fakeHost()
  host.script((run) => says(run, ["Hel", "lo."]))
  const store = open(host)
  await store.start()
  assert.equal(await store.send("hi"), true)
  // Drawn at once, before the stream says anything.
  assert.deepEqual(shown(store.get())[0], "user: hi")
  await until(() => store.get().run === null && store.get().ids.length === 2)
  assert.deepEqual(shown(store.get()), ["user: hi", "agent: Hello."])
  assert.equal(store.get().holder, store.attachment())
})

test("a reload shows the history without replaying deltas, and a second tab sees the same", async () => {
  const host = fakeHost()
  host.script((run, text) => says(run, [`You said `, text, `.`]))
  const first = open(host)
  await first.start()
  await first.send("one")
  await until(() => first.get().run === null && first.get().ids.length === 2)
  await first.send("two")
  await until(() => first.get().run === null && first.get().ids.length === 4)

  const before = host.requests.length
  const reloaded = open(host)
  await reloaded.start()
  await until(() => reloaded.get().loaded && reloaded.get().ids.length === 4)
  assert.deepEqual(shown(reloaded.get()), shown(first.get()))
  assert.deepEqual(shown(reloaded.get()), ["user: one", "agent: You said one.", "user: two", "agent: You said two."])
  // History is one window read, drawn at once; the stream is followed after its head. What the
  // conversation can do (capabilities.steer) is read once, beside it.
  const head = host.conversation().log.length
  const paths = host.requests.slice(before).map((r) => `${r.method} ${r.path.replace(/att-\d+/, "att")}`)
  assert.deepEqual(paths, [
    "POST /agents/desk/conversation",
    `POST /conversations/${host.conversation().id}/attachments`,
    `GET /conversations/${host.conversation().id}`,
    `GET /conversations/${host.conversation().id}/history?runs=13`,
    `GET /conversations/${host.conversation().id}/events?attachment=att&after=${head}`,
  ])
})

test("a long conversation draws its latest runs; older ones are read on demand and by a search hit", async () => {
  const host = fakeHost()
  host.script((run, text) => says(run, [`You said `, text, `.`]))
  const first = open(host)
  await first.start()
  for (const n of ["one", "two", "three", "four", "five"]) {
    await first.send(n)
    await until(() => first.get().run === null && first.get().items[first.get().ids.at(-1) ?? ""]?.kind === "text")
  }
  const later = open(host, { historyRuns: 2 })
  await later.start()
  await until(() => later.get().loaded)
  assert.deepEqual(shown(later.get()), ["user: four", "agent: You said four.", "user: five", "agent: You said five."])
  assert.equal(later.get().older?.more, true)

  await later.loadOlder()
  assert.deepEqual(shown(later.get()).slice(0, 2), ["user: two", "agent: You said two."])
  assert.equal(later.get().ids.length, 8)

  const [hit] = await later.search("SAID ONE")
  assert.ok(hit)
  const id = await later.jumpTo(hit)
  assert.equal(later.get().older?.more, false)
  assert.equal(id, later.get().ids[0])
  assert.deepEqual(shown(later.get()).slice(0, 2), ["user: one", "agent: You said one."])
})

test("a tab that joins while the answer is being written gets what was written so far and the rest", async () => {
  const host = fakeHost()
  host.script(() => [])
  const sender = open(host)
  await sender.start()
  await sender.send("go")
  await until(() => sender.get().run !== null)
  const run = sender.get().run as string
  host.publish([
    { verb: "message.start", run_id: run, role: "assistant", message_id: "a" },
    { verb: "part.start", run_id: run, part_id: "p1", kind: "text" },
    { verb: "part.delta", run_id: run, part_id: "p1", text: "First half, " },
  ])
  const viewer = open(host, { role: "viewer" })
  await viewer.start()
  await until(() => shown(viewer.get()).includes("agent: First half, …"))
  host.publish([
    { verb: "part.delta", run_id: run, part_id: "p1", text: "second half." },
    { verb: "part.end", run_id: run, part_id: "p1", final: { text: "First half, second half." } },
    { verb: "run.finish", run_id: run, reason: "stop" },
  ])
  await until(() => viewer.get().run === null)
  assert.deepEqual(shown(viewer.get()), ["user: go", "agent: First half, second half."])
  assert.deepEqual(shown(sender.get()), shown(viewer.get()))
  // A viewer cannot type until it takes over, which makes it a controller.
  assert.equal(await viewer.send("me too"), false)
  assert.equal(viewer.role(), "viewer")
  assert.equal(await viewer.takeover(), true)
  assert.equal(viewer.role(), "controller")
  host.script((r) => says(r, ["ok"]))
  assert.equal(await viewer.send("now me"), true)
  await until(() => sender.get().run === null && sender.get().ids.length === 4)
  assert.equal(sender.get().holder, viewer.attachment())
})

test("a committed-only attachment draws the same final messages as a streaming one", async () => {
  const host = fakeHost()
  host.script((run) => [
    { verb: "message.start", run_id: run, role: "assistant", message_id: "a" },
    { verb: "part.start", run_id: run, part_id: "t1", kind: "tool_call", meta: { name: "notes_read" } },
    { verb: "part.end", run_id: run, part_id: "t1", final: { path: "a.md" } },
    { verb: "part.start", run_id: run, part_id: "r1", kind: "tool_result", meta: { call_id: "t1" } },
    { verb: "part.delta", run_id: run, part_id: "r1", text: "# A" },
    { verb: "part.end", run_id: run, part_id: "r1", final: { text: "# A", is_error: false } },
    ...says(run, ["It is ", "a note."]).slice(1),
  ])
  const streaming = open(host)
  const committed = open(host, { role: "viewer", stream: "committed" })
  await streaming.start()
  await committed.start()
  await streaming.send("read it")
  await until(() => streaming.get().run === null && streaming.get().ids.length === 3)
  await until(() => committed.get().run === null && committed.get().ids.length === 3)
  assert.deepEqual(shown(committed.get()), ["user: read it", "tool notes_read: done (# A)", "agent: It is a note."])
  assert.deepEqual(shown(committed.get()), shown(streaming.get()))
  assert.deepEqual(committed.get().items, streaming.get().items)
})

test("a dropped stream resumes after the last event seen, with nothing doubled or missed", async () => {
  const host = fakeHost()
  host.script(() => [])
  const store = open(host)
  await store.start()
  await store.send("go")
  await until(() => store.get().run !== null)
  const run = store.get().run as string
  host.publish([
    { verb: "message.start", run_id: run, role: "assistant", message_id: "a" },
    { verb: "part.start", run_id: run, part_id: "p1", kind: "text" },
    { verb: "part.delta", run_id: run, part_id: "p1", text: "one " },
  ])
  await until(() => shown(store.get()).includes("agent: one …"))
  host.dropStreams()
  host.publish([{ verb: "part.delta", run_id: run, part_id: "p1", text: "two " }])
  await until(() => shown(store.get()).includes("agent: one two …"), 4000)
  const resumed = host.requests.filter((r) => r.path.includes("/events")).at(-1)
  assert.ok(Number(resumed?.headers["Last-Event-ID"]) > 0, "the reconnect names the cursor it has")
})

test("after a generation bump the page attaches again and keeps its place", async () => {
  const host = fakeHost()
  host.script((run) => says(run, ["ok"]))
  const store = open(host)
  await store.start()
  await store.send("before")
  await until(() => store.get().run === null && store.get().ids.length === 2)
  const was = store.attachment()
  host.bump()
  await until(() => store.attachment() !== was && store.get().generation === 2, 4000)
  assert.equal(store.get().holder, null, "the lease is not carried across")
  assert.equal(await store.send("after"), true)
  await until(() => store.get().run === null && store.get().ids.length === 4)
  assert.deepEqual(shown(store.get()), ["user: before", "agent: ok", "user: after", "agent: ok"])
})

test("New resets the conversation and every attached page follows to the new one", async () => {
  const host = fakeHost()
  host.script((run) => says(run, ["ok"]))
  const a = open(host)
  const b = open(host, { role: "viewer" })
  await a.start()
  await b.start()
  await a.send("old talk")
  await until(() => b.get().run === null && b.get().ids.length === 2)
  const old = host.conversation().id
  await a.newThread()
  await until(() => a.get().ids.length === 0 && b.get().ids.length === 0, 4000)
  assert.notEqual(host.conversation().id, old)
  await a.send("new talk")
  await until(() => b.get().run === null && b.get().ids.length === 2, 4000)
  assert.deepEqual(shown(b.get()), ["user: new talk", "agent: ok"])
})

test("a second controller is refused until it takes over; then the first is", async () => {
  const host = fakeHost()
  host.script((run) => says(run, ["ok"]))
  const one = open(host)
  const two = open(host)
  await one.start()
  await two.start()
  await one.send("mine")
  await until(() => two.get().run === null && two.get().ids.length === 2)
  assert.equal(await two.send("not yet"), false)
  assert.match(two.get().error, /Another window has the input/)
  assert.deepEqual(shown(two.get()), ["user: mine", "agent: ok"], "the refused message is taken back")
  assert.equal(await two.takeover(), true)
  assert.equal(await two.send("now mine"), true)
  await until(() => one.get().run === null && one.get().ids.length === 4)
  assert.equal(one.get().holder, two.attachment())
  assert.equal(await one.send("too late"), false)
})

test("a turn the host refuses keeps the message and shows the reason", async () => {
  const host = fakeHost()
  const store = open(host)
  await store.start()
  host.refuseNext("halted", "A reflex stopped this: not during focus time.")
  assert.equal(await store.send("do the thing"), true)
  assert.deepEqual(shown(store.get()), ["user: do the thing", "note: A reflex stopped this: not during focus time."])
  assert.equal(store.get().run, null)
})

test("a message the app wrote shows its label, for the sender and for a viewer", async () => {
  const host = fakeHost()
  host.script((run) => says(run, ["done"]))
  const sender = open(host)
  const viewer = open(host, { role: "viewer" })
  await sender.start()
  await viewer.start()
  await sender.send("(long generated prompt)", { auto: "Morning summary" })
  await until(() => viewer.get().run === null && viewer.get().ids.length === 2)
  assert.deepEqual(shown(viewer.get()), ["user: [Morning summary]", "agent: done"])
  assert.deepEqual(shown(sender.get()), shown(viewer.get()))
})

test("the reducer ignores an event it has already taken, and a gap drops what was half drawn", () => {
  const evs: StreamEvent[] = [
    { seq: 1, verb: "run.start", run_id: "r" },
    { seq: 2, verb: "message.start", run_id: "r", role: "assistant" },
    { seq: 3, verb: "part.start", run_id: "r", part_id: "p", kind: "text" },
    { seq: 4, verb: "part.delta", run_id: "r", part_id: "p", text: "half" },
  ]
  let s = evs.reduce(reduceConversation, initialState)
  const same = reduceConversation(s, evs[3] as StreamEvent)
  assert.equal(same, s, "a repeated event changes nothing")
  // A gap carries no cursor: the place is kept.
  s = reduceConversation(s, { verb: "gap", reason: "retention" } as StreamEvent)
  assert.deepEqual(shown(s), ["note: Part of this conversation could not be replayed."])
  assert.equal(s.cursor, 4)
})

test("the Nanite runner's events draw a turn: steps, usage and slots change nothing, tools pair by call", () => {
  // The shapes are the real runner's (nanite/chatrunner): a step is step.start, an assistant
  // message, step.finish; a tool call's part is named by its call id and its result by
  // "<call>#result"; a call to a tool that does not exist is still a call and an error result.
  const run = "run_1"
  let seq = 0
  const ev = (verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ v: "chatstream/v1", seq: ++seq, run_id: run, verb, ...more }) as StreamEvent
  const events: StreamEvent[] = [
    ev("run.start"),
    ev("message.start", { role: "user", message_id: "msg_u", meta: { request_id: "r1" } }),
    ev("part.start", { part_id: "part_u", kind: "text" }),
    ev("part.end", { part_id: "part_u", final: { text: "what notes are there?" } }),
    ev("message.end", { message_id: "msg_u" }),
    ev("activity", { kind: "nanite.slots", value: { slots: [{ name: "agent", tokens: 331, changed: true }] } }),
    ev("usage", { usage: { scope: "delta", uncached_input: 4, output: 0, total: 4 } }),
    ev("step.start", { step_id: "step-1" }),
    ev("message.start", { role: "assistant", message_id: "msg-1" }),
    ev("part.start", { part_id: "msg-1.reasoning-1", kind: "reasoning" }),
    ev("part.delta", { part_id: "msg-1.reasoning-1", text: "thinking" }),
    ev("part.end", { part_id: "msg-1.reasoning-1", final: { text: "thinking" } }),
    ev("part.start", { part_id: "toolu_1", kind: "tool_call", meta: { call_id: "toolu_1", name: "notes_list" } }),
    ev("part.end", { part_id: "toolu_1", final: {} }),
    ev("part.start", { part_id: "toolu_2", kind: "tool_call", meta: { call_id: "toolu_2", name: "no_such_tool" } }),
    ev("part.end", { part_id: "toolu_2", final: { a: 1 } }),
    ev("part.start", { part_id: "toolu_1#result", kind: "tool_result", meta: { call_id: "toolu_1", is_error: false } }),
    ev("part.end", { part_id: "toolu_1#result", final: { text: '{"notes":[]}', is_error: false } }),
    ev("part.start", { part_id: "toolu_2#result", kind: "tool_result", meta: { call_id: "toolu_2", is_error: true } }),
    ev("part.end", { part_id: "toolu_2#result", final: { text: "unknown tool", is_error: true } }),
    ev("message.end", { message_id: "msg-1" }),
    ev("step.finish", { step_id: "step-1" }),
    ev("activity", { kind: "nanite.compact", value: { state: "start", before: 9000 } }),
    ev("activity", { kind: "nanite.compact", value: { state: "done", before: 9000, after: 1200 } }),
    ev("activity", { kind: "nanite.subagent", value: { state: "start", id: "c1" } }),
    ev("step.start", { step_id: "step-2" }),
    ev("message.start", { role: "assistant", message_id: "msg-2" }),
    ev("part.start", { part_id: "msg-2.text-1", kind: "text" }),
    ev("part.delta", { part_id: "msg-2.text-1", text: "None " }),
    ev("part.delta", { part_id: "msg-2.text-1", text: "yet." }),
    ev("part.end", { part_id: "msg-2.text-1", final: { text: "None yet." } }),
    ev("message.end", { message_id: "msg-2" }),
    ev("step.finish", { step_id: "step-2" }),
    ev("run.finish", { reason: "stop", usage: { scope: "final", total: 10 } }),
  ]
  let s: ChatState = initialState
  const idsAt: number[] = []
  for (const e of events) {
    s = reduceConversation(s, e)
    idsAt.push(s.ids.length)
  }
  assert.deepEqual(shown(s), [
    "user: what notes are there?",
    "thinking: thinking",
    'tool notes_list: done ({"notes":[]})',
    "tool no_such_tool: error (unknown tool)",
    "note: The older part of this conversation was summarised for the model. Every message is still here.",
    "agent: None yet.",
  ])
  assert.equal(s.run, null)
  // Steps, usage, slots and subagent activity add no row; reasoning adds one (a thinking item,
  // which the embedded thread does not draw), and its delta and end add none.
  for (const i of [5, 6, 7, 10, 11, 21, 24, 25]) assert.equal(idsAt[i], idsAt[i - 1], events[i].verb)
  const call = s.items[`${run}:toolu_2`]
  assert.deepEqual(call?.kind === "tool" && call.input, { a: 1 })
})

test("a question asked after the lease lapsed is still answered: the page takes the lease first", async () => {
  const host = fakeHost()
  host.script(() => [])
  const store = open(host)
  await store.start()
  await store.send("deploy it")
  await until(() => store.get().run !== null)
  const run = store.get().run as string
  // More than 90 s into the run, the lease the send took has lapsed; then the agent asks.
  host.lapse()
  host.publish([
    {
      verb: "approval.request",
      run_id: run,
      approval_id: "ap1",
      descriptor: { tool: "cerberus_resource_deploy", input: {} },
    } as StreamEvent,
  ])
  await until(() => store.get().approval !== null)
  await store.answer("always")
  assert.equal(store.get().error, "", store.get().error)
  const answered = host.requests.filter((r) => r.path.endsWith("/approvals/ap1"))
  assert.equal(answered.length, 1)
  assert.equal(store.get().holder, store.attachment())
})

test("an answer while another window holds the input says so and keeps the question", async () => {
  const host = fakeHost()
  host.script(() => [])
  const store = open(host)
  await store.start()
  await store.send("go")
  await until(() => store.get().run !== null)
  const run = store.get().run as string
  const other = open(host)
  await other.start()
  await other.takeover()
  host.publish([
    { verb: "approval.request", run_id: run, approval_id: "ap2", descriptor: { tool: "x", input: {} } } as StreamEvent,
  ])
  await until(() => store.get().approval !== null)
  await store.answer("once")
  assert.match(store.get().error, /Another window has the input/)
  assert.notEqual(store.get().approval, null, "the question stays to be answered")
})

test("front-desk plans and deliveries survive replay without duplicate rows", () => {
  let s = initialState
  const events = [
    { seq: 1, run_id: "desk1", verb: "run.start" },
    {
      seq: 2,
      run_id: "desk1",
      verb: "activity",
      kind: "nanite.desk.plan",
      value: { id: "plan-1", disposition: "suggest", card: "Read two sources" },
    },
    { seq: 3, run_id: "desk1", verb: "run.finish" },
    { seq: 4, run_id: "delivery1", verb: "run.start" },
    {
      seq: 5,
      run_id: "delivery1",
      verb: "activity",
      kind: "nanite.notice",
      value: { id: "notice-1", kind: "desk", body: "PILOT_SUM=80" },
    },
    { seq: 6, run_id: "delivery1", verb: "run.finish" },
  ]
  for (const event of events) s = reduceConversation(s, event)
  assert.equal(s.ids.length, 2)
  assert.equal(s.items["desk1:plan:plan-1"].kind, "plan")
  assert.deepEqual(s.items["delivery1:delivery:notice-1"], {
    kind: "notice",
    id: "delivery1:delivery:notice-1",
    text: "PILOT_SUM=80",
    tone: "quiet",
  })
  const replayed = events.reduce(reduceConversation, s)
  assert.equal(replayed, s)
})

test("an interrupted-turn offer outlives its run; a blocked one never offers resume, and a reset clears it", () => {
  // The shapes are nanite/chatrunner's: each offer or disposition is a run of its own.
  let seq = 0
  const announce = (run: string, kind: string, value: Record<string, unknown>): StreamEvent[] =>
    [
      { seq: ++seq, run_id: run, verb: "run.start" },
      { seq: ++seq, run_id: run, verb: "activity", kind, value },
      { seq: ++seq, run_id: run, verb: "run.finish", reason: "stop" },
    ] as StreamEvent[]
  let s: ChatState = initialState
  const take = (events: StreamEvent[]) => {
    for (const e of events) s = reduceConversation(s, e)
  }

  take(announce("o1", "nanite.interrupted", { turn: "t1", actions: ["resume", "discard"] }))
  assert.deepEqual(s.interrupted, { turn: "t1", actions: ["resume", "discard"], integrity: "", reason: "" })
  assert.equal(s.run, null)

  // Blocked: resume is dropped even if a host named it.
  take(
    announce("o2", "nanite.interrupted", { turn: "t1", actions: ["resume", "discard", "reset"], integrity: "blocked" }),
  )
  assert.deepEqual(s.interrupted?.actions, ["discard", "reset"])
  assert.equal(s.interrupted?.integrity, "blocked")

  // Discarding the turn leaves the reset-only offer the runner announces next.
  take(announce("d1", "nanite.interrupted", { turn: "t1", disposition: "discarded", reason: "requested" }))
  assert.equal(s.interrupted, null)
  take(announce("o3", "nanite.interrupted", { actions: ["reset"], integrity: "blocked" }))
  assert.deepEqual(s.interrupted, { turn: "", actions: ["reset"], integrity: "blocked", reason: "" })

  take(
    announce("r1", "nanite.chat_reset", {
      previous_conversation: "chat-c1",
      conversation: "chat-c1-g1",
      reason: "integrity",
    }),
  )
  assert.equal(s.interrupted, null)
  assert.deepEqual(shown(s), [
    "note: The interrupted turn was discarded.",
    "note: The agent starts a new history here. The earlier one is kept on disk; this conversation is unchanged.",
  ])
})

test("a resumed turn that answers clears the offer", () => {
  let s: ChatState = initialState
  const events = [
    { seq: 1, run_id: "o1", verb: "run.start" },
    { seq: 2, run_id: "o1", verb: "activity", kind: "nanite.interrupted", value: { turn: "t1", actions: ["resume"] } },
    { seq: 3, run_id: "o1", verb: "run.finish" },
    { seq: 4, run_id: "resumed", verb: "run.start" },
    { seq: 5, run_id: "resumed", verb: "message.start", role: "assistant", message_id: "m" },
    { seq: 6, run_id: "resumed", verb: "part.start", part_id: "p", kind: "text" },
  ] as StreamEvent[]
  for (const e of events.slice(0, 5)) s = reduceConversation(s, e)
  assert.notEqual(s.interrupted, null)
  s = reduceConversation(s, events[5])
  assert.equal(s.interrupted, null)
})

test("a conversation with no messages yet opens empty (the host sends events: null)", async () => {
  const host = fakeHost()
  const store = open(host)
  await store.start()
  await until(() => store.get().loaded)
  assert.equal(store.get().error, "")
  assert.deepEqual(store.get().ids, [])
})

test("message identities survive history, completion and reconnect without crossing runs or text parts", () => {
  let s = initialState
  let seq = 0
  const take = (run_id: string, verb: string, rest: Partial<StreamEvent> = {}) => {
    const event = { seq: ++seq, run_id, verb, ...rest }
    s = reduceConversation(s, event)
    assert.equal(reduceConversation(s, event), s, "replayed cursor is ignored")
  }
  for (const run of ["old", "new"]) {
    take(run, "run.start")
    take(run, "message.start", { role: "assistant", message_id: "same-message-id" })
    for (const part of ["first", "last"]) {
      take(run, "part.start", { kind: "text", part_id: part })
      take(run, "part.end", { part_id: part, final: { text: "identical answer" } })
      // A tool call between keeps the two parts two texts (consecutive ones are one).
      if (part === "first") take(run, "part.start", { kind: "tool_call", part_id: `${part}-tool`, meta: { name: "t" } })
    }
    take(run, "message.end", { message_id: "same-message-id" })
    take(run, "run.finish")
  }
  assert.equal(lastMessageText(s, "old", "same-message-id")?.id, "old:last")
  assert.equal(lastMessageText(s, "new", "same-message-id")?.id, "new:last")
  assert.equal(lastMessageText(s, "unknown", "same-message-id"), null)
  take("third", "run.start")
  take("third", "part.start", { kind: "text", part_id: "missing-message" })
  assert.equal(lastMessageText(s, "third", "same-message-id"), null, "missing wire identity is not guessed")
  take("third", "part.start", { kind: "text", part_id: "explicit", message_id: "known" })
  assert.equal(lastMessageText(s, "third", "known")?.id, "third:explicit")
  assert.equal(lastMessageText(s, "third", ""), null)
})

test("message completion is announced once from live output, with its original clock", async () => {
  const host = fakeHost()
  const ended = "2026-01-01T10:00:00.123Z"
  host.script((run) => [
    { verb: "message.start", run_id: run, role: "assistant", message_id: "answer" },
    { verb: "part.start", run_id: run, part_id: "text", kind: "text" },
    { verb: "part.end", run_id: run, part_id: "text", final: { text: "done" } },
    { verb: "message.end", run_id: run, message_id: "answer", time: ended },
    { verb: "run.finish", run_id: run },
  ])
  const store = open(host)
  const completions: CompletedMessage[] = []
  store.onMessageEnd((message) => completions.push(message))
  await store.start()
  await store.send("go")
  await until(() => completions.length === 1)
  assert.equal(completions[0].endedAt, Date.parse(ended))
  assert.equal(completions[0].conversationId, store.conversation())
  assert.equal(completions[0].messageId, "answer")
  const reloaded = open(host)
  const replays: CompletedMessage[] = []
  reloaded.onMessageEnd((message) => replays.push(message))
  await reloaded.start()
  await until(() => reloaded.get().loaded)
  assert.deepEqual(replays, [], "history must not restart a message timer")
  host.dropStreams()
  await until(() => host.requests.filter((r) => r.path.includes("/events?")).length >= 4)
  assert.equal(completions.length, 1)
  assert.equal(replays.length, 0)
  store.dispose()
  reloaded.dispose()
})

/** One assistant message of the given pieces: a string is a text part, `{ tool }` a tool call. */
function splitTurn(pieces: (string | { tool: string })[], how: "live" | "history", message = "msg-1"): StreamEvent[] {
  let seq = 0
  const run = "run_split"
  const ev = (verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ seq: ++seq, run_id: run, verb, ...more }) as StreamEvent
  const out = [ev("run.start"), ev("message.start", { role: "assistant", message_id: message })]
  pieces.forEach((piece, i) => {
    if (typeof piece !== "string") {
      out.push(ev("part.start", { part_id: piece.tool, kind: "tool_call", meta: { name: "Bash" } }))
      out.push(ev("part.end", { part_id: piece.tool, final: {} }))
      return
    }
    const part = `text-${i}`
    out.push(ev("part.start", { part_id: part, kind: "text" }))
    // Live, each part streams in two deltas; history carries only the finished text.
    if (how === "live")
      for (const d of [piece.slice(0, 3), piece.slice(3)].filter(Boolean))
        out.push(ev("part.delta", { part_id: part, text: d }))
    out.push(ev("part.end", { part_id: part, final: { text: piece } }))
  })
  out.push(ev("message.end", { message_id: message }), ev("run.finish", { reason: "stop" }))
  return out
}

test("consecutive text parts of one message are one text, live and from history", () => {
  // The owner's message as the host stored it: one sentence cut into three parts mid-reference.
  const pieces = ["57, #58 and #63 are closed. #", "65 is already r", "ebased onto current main."]
  for (const how of ["live", "history"] as const) {
    const s = splitTurn(pieces, how).reduce(reduceConversation, initialState)
    assert.deepEqual(shown(s), ["agent: 57, #58 and #63 are closed. #65 is already rebased onto current main."], how)
    assert.deepEqual(s.ids, ["run_split:text-0"], `${how}: the item keeps the first part's id`)
  }
})

test("a text part streams into the text before it, and its end replaces only its own text", () => {
  let seq = 0
  const ev = (verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ seq: ++seq, run_id: "r", verb, ...more }) as StreamEvent
  let s = [
    ev("run.start"),
    ev("message.start", { role: "assistant", message_id: "m" }),
    ev("part.start", { part_id: "a", kind: "text" }),
    ev("part.delta", { part_id: "a", text: "See tesseract:01M8" }),
    ev("part.end", { part_id: "a", final: { text: "See tesseract:01M8" } }),
    ev("part.start", { part_id: "b", kind: "text" }),
    ev("part.delta", { part_id: "b", text: "N6MY3REK6D" }),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: See tesseract:01M8N6MY3REK6D…"], "drawn as it streams, one item")
  s = reduceConversation(s, ev("part.delta", { part_id: "b", text: "RRT2S3CNZQ0V" }))
  assert.deepEqual(shown(s), ["agent: See tesseract:01M8N6MY3REK6DRRT2S3CNZQ0V…"])
  // The part's final is its own whole text: it replaces what streamed of it, not the part before.
  s = reduceConversation(s, ev("part.end", { part_id: "b", final: { text: "N6MY3REK6DRRT2S3CNZQ0V." } }))
  assert.deepEqual(shown(s), ["agent: See tesseract:01M8N6MY3REK6DRRT2S3CNZQ0V."])
  // A gap while a joined part is open drops only that part.
  s = [ev("part.start", { part_id: "c", kind: "text" }), ev("part.delta", { part_id: "c", text: " And then" })].reduce(
    reduceConversation,
    s,
  )
  assert.deepEqual(shown(s), ["agent: See tesseract:01M8N6MY3REK6DRRT2S3CNZQ0V. And then…"])
  s = reduceConversation(s, { verb: "gap", reason: "retention" } as StreamEvent)
  assert.deepEqual(shown(s), [
    "agent: See tesseract:01M8N6MY3REK6DRRT2S3CNZQ0V.",
    "note: Part of this conversation could not be replayed.",
  ])
})

test("text parts with a tool call, another message or another run between them stay apart", () => {
  const s = splitTurn(["Before the call, #", { tool: "toolu_1" }, "65 after it."], "history").reduce(
    reduceConversation,
    initialState,
  )
  assert.deepEqual(shown(s), ["agent: Before the call, #", "tool Bash: done", "agent: 65 after it."])

  let seq = 0
  const ev = (run: string, verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ seq: ++seq, run_id: run, verb, ...more }) as StreamEvent
  const text = (run: string, part: string, t: string) => [
    ev(run, "part.start", { part_id: part, kind: "text" }),
    ev(run, "part.end", { part_id: part, final: { text: t } }),
  ]
  const apart = [
    ev("r1", "run.start"),
    ev("r1", "message.start", { role: "assistant", message_id: "m1" }),
    ...text("r1", "a", "One message."),
    ev("r1", "message.end", { message_id: "m1" }),
    ev("r1", "message.start", { role: "assistant", message_id: "m2" }),
    ...text("r1", "b", "Another message."),
    ev("r1", "message.end", { message_id: "m2" }),
    ev("r1", "run.finish", { reason: "stop" }),
    ev("r2", "run.start"),
    ev("r2", "message.start", { role: "assistant", message_id: "m2" }),
    ...text("r2", "a", "Another run."),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(apart), ["agent: One message.", "agent: Another message.", "agent: Another run."])
})

test("assistant messages without message ids are never joined", () => {
  let seq = 0
  const ev = (verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ seq: ++seq, run_id: "r", verb, ...more }) as StreamEvent
  const s = [
    ev("run.start"),
    ev("message.start", { role: "assistant" }),
    ev("part.start", { part_id: "a", kind: "text" }),
    ev("part.end", { part_id: "a", final: { text: "One." } }),
    ev("message.end"),
    ev("message.start", { role: "assistant" }),
    ev("part.start", { part_id: "b", kind: "text" }),
    ev("part.end", { part_id: "b", final: { text: "Two." } }),
    ev("message.end"),
    // Parts with no message at all are not joined either.
    ev("part.start", { part_id: "c", kind: "text" }),
    ev("part.end", { part_id: "c", final: { text: "Three." } }),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: One.", "agent: Two.", "agent: Three."])
})

test("a text part that starts again replaces its own text, joined or not", () => {
  let seq = 0
  const ev = (verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ seq: ++seq, run_id: "r", verb, ...more }) as StreamEvent
  const begin = [ev("run.start"), ev("message.start", { role: "assistant", message_id: "m" })]
  // The first part of a message, started again: drawn afresh, as before joining.
  let s = [
    ...begin,
    ev("part.start", { part_id: "a", kind: "text" }),
    ev("part.delta", { part_id: "a", text: "first try" }),
    ev("part.end", { part_id: "a", final: { text: "first try" } }),
    ev("part.start", { part_id: "a", kind: "text" }),
    ev("part.delta", { part_id: "a", text: "second" }),
    ev("part.end", { part_id: "a", final: { text: "second" } }),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: second"])
  // A joined part started again: only its own text is replaced, the part before it stays.
  s = [
    ev("part.start", { part_id: "b", kind: "text" }),
    ev("part.delta", { part_id: "b", text: " then a slip" }),
    ev("part.end", { part_id: "b", final: { text: " then a slip" } }),
    ev("part.start", { part_id: "b", kind: "text" }),
    ev("part.delta", { part_id: "b", text: " then right" }),
  ].reduce(reduceConversation, s)
  assert.deepEqual(shown(s), ["agent: second then right…"])
  s = reduceConversation(s, ev("part.end", { part_id: "b", final: { text: " then right." } }))
  assert.deepEqual(shown(s), ["agent: second then right."])
})

/** Events of run "r", numbered; and a whole text part (start, deltas, end with its final). */
function partsRig() {
  let seq = 0
  const ev = (verb: string, more: Record<string, unknown> = {}): StreamEvent =>
    ({ seq: ++seq, run_id: "r", verb, ...more }) as StreamEvent
  const text = (part: string, deltas: string[], final?: string) => [
    ev("part.start", { part_id: part, kind: "text" }),
    ...deltas.map((d) => ev("part.delta", { part_id: part, text: d })),
    ev("part.end", { part_id: part, ...(final === undefined ? {} : { final: { text: final } }) }),
  ]
  const open = [ev("run.start"), ev("message.start", { role: "assistant", message_id: "m" })]
  const close = () => [ev("message.end", { message_id: "m" }), ev("run.finish", { reason: "stop" })]
  return { ev, text, open, close }
}

test("a restarted part of a joined text changes only its own text, wherever it is", () => {
  // A middle part restarts after a later part finished: the later part's text stays.
  let r = partsRig()
  let s = [...r.open, ...r.text("a", ["A|"], "A|"), ...r.text("b", ["b-old|"], "b-old|"), ...r.text("c", ["C"], "C")]
    .concat([...r.text("b", ["B|"], "B|"), ...r.close()])
    .reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: A|B|C"])
  // The first part restarts after a later part finished.
  r = partsRig()
  s = [...r.open, ...r.text("a", ["a-old|"], "a-old|"), ...r.text("b", ["B"], "B"), ...r.text("a", ["A|"], "A|")]
    .concat(r.close())
    .reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: A|B"])
  // The first part restarts while a joined part is still open: both keep writing their own text.
  r = partsRig()
  s = [
    ...r.open,
    ...r.text("a", ["a-old|"], "a-old|"),
    r.ev("part.start", { part_id: "b", kind: "text" }),
    r.ev("part.delta", { part_id: "b", text: "B1" }),
    r.ev("part.start", { part_id: "a", kind: "text" }),
    r.ev("part.delta", { part_id: "a", text: "A|" }),
    r.ev("part.delta", { part_id: "b", text: "B2" }),
    r.ev("part.end", { part_id: "b", final: { text: "B1B2" } }),
    r.ev("part.end", { part_id: "a", final: { text: "A|" } }),
    ...r.close(),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: A|B1B2"])
  // A joined part restarts after a tool call was drawn: the tool and the text after it stay.
  r = partsRig()
  s = [
    ...r.open,
    ...r.text("a", ["A|"], "A|"),
    ...r.text("b", ["b-old"], "b-old"),
    r.ev("part.start", { part_id: "t", kind: "tool_call", meta: { name: "Bash" } }),
    r.ev("part.end", { part_id: "t", final: {} }),
    ...r.text("d", ["D"], "D"),
    ...r.text("b", ["B"], "B"),
    ...r.close(),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: A|B", "tool Bash: done", "agent: D"])
})

test("two open text parts never write into each other, and a gap drops only open parts", () => {
  let r = partsRig()
  let s = [
    ...r.open,
    ...r.text("a", ["Alpha "], "Alpha "),
    r.ev("part.start", { part_id: "b", kind: "text" }), // joins a
    r.ev("part.start", { part_id: "c", kind: "text" }), // b is still open: c is its own text
    r.ev("part.delta", { part_id: "b", text: "be" }),
    r.ev("part.delta", { part_id: "c", text: "ga" }),
    r.ev("part.end", { part_id: "c", final: { text: "gamma!" } }),
    r.ev("part.end", { part_id: "b", final: { text: "BETA" } }),
    ...r.close(),
  ].reduce(reduceConversation, initialState)
  assert.deepEqual(shown(s), ["agent: Alpha BETA", "agent: gamma!"])
  // A restarted joined part still open when a gap comes: the finished part before it stays.
  r = partsRig()
  s = [
    ...r.open,
    ...r.text("a", ["A|"], "A|"),
    ...r.text("b", ["slip"], "slip"),
    r.ev("part.start", { part_id: "b", kind: "text" }),
    r.ev("part.delta", { part_id: "b", text: "B-partial" }),
  ].reduce(reduceConversation, initialState)
  s = reduceConversation(s, { verb: "gap", reason: "retention" } as StreamEvent)
  assert.deepEqual(shown(s), ["agent: A|", "note: Part of this conversation could not be replayed."])
})
