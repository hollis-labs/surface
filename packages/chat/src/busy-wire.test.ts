import assert from "node:assert/strict"
import { test } from "node:test"
import { fakeHost, until } from "../test/fake-host.ts"
import { reduceConversation, userItemId } from "./conversation-reduce.ts"
import { createConversationStore } from "./conversation-store.ts"
import { type ChatItem, type ChatState, initialState } from "./reduce.ts"
import type { StreamEvent } from "./stream.ts"

const now = (flush: () => void) => flush()
const open = (host: ReturnType<typeof fakeHost>) =>
  createConversationStore({ agent: "desk", fetch: host.fetch, schedule: now })

/** What a person would read: each item's kind and words, in order. */
const shown = (s: ChatState) =>
  s.ids.map((id) => {
    const it = s.items[id] as ChatItem
    if (it.kind === "user") return `user: ${it.text}`
    if (it.kind === "text") return `agent: ${it.text}`
    return it.kind
  })

let seq = 0
const ev = (e: Omit<StreamEvent, "seq">): StreamEvent => ({ ...e, seq: ++seq }) as StreamEvent
const reduce = (s: ChatState, events: Omit<StreamEvent, "seq">[]) =>
  events.reduce((acc, e) => reduceConversation(acc, ev(e)), s)
const text = (run: string, part: string, said: string, message = `${run}-a`): Omit<StreamEvent, "seq">[] => [
  { verb: "part.start", run_id: run, part_id: part, kind: "text", message_id: message },
  { verb: "part.end", run_id: run, part_id: part, final: { text: said } },
]

test("a message sent into the running run is the owner's message at that point, once", () => {
  let s = reduce(initialState, [
    { verb: "run.start", run_id: "r1" },
    { verb: "message.start", run_id: "r1", role: "user", message_id: "u", meta: { request_id: "q1" } },
    { verb: "part.start", run_id: "r1", part_id: "u1", kind: "text" },
    { verb: "part.end", run_id: "r1", part_id: "u1", final: { text: "build it" } },
    { verb: "message.end", run_id: "r1", message_id: "u" },
    { verb: "message.start", run_id: "r1", role: "assistant", message_id: "a1" },
    ...text("r1", "p1", "Building.", "a1"),
    { verb: "message.end", run_id: "r1", message_id: "a1" },
  ])
  // Another tab, or a reload: the steer is drawn where it came.
  const steer = {
    verb: "activity",
    kind: "chat.steer",
    run_id: "r1",
    value: { text: "and test it", attachment: "x", request_id: "q2" },
  }
  s = reduce(s, [
    steer,
    { verb: "message.start", run_id: "r1", role: "assistant", message_id: "a2" },
    ...text("r1", "p2", "Testing too.", "a2"),
  ])
  assert.deepEqual(shown(s), ["user: build it", "agent: Building.", "user: and test it", "agent: Testing too."])
  assert.equal(s.run, "r1", "the run goes on")
  // The page that sent it drew it at once; the activity keeps that item in its place.
  let mine = reduce(initialState, [{ verb: "run.start", run_id: "r2" }])
  mine = {
    ...mine,
    ids: [...mine.ids, userItemId("q3")],
    items: { ...mine.items, [userItemId("q3")]: { kind: "user", id: userItemId("q3"), text: "now" } },
  }
  mine = reduce(mine, [
    { verb: "activity", kind: "chat.steer", run_id: "r2", value: { text: "now", request_id: "q3" } },
  ])
  assert.deepEqual(shown(mine), ["user: now"], "not shown twice")
  // Without a request id it still gets an item of its own.
  const bare = reduce(initialState, [
    { verb: "run.start", run_id: "r3" },
    { verb: "activity", kind: "chat.steer", run_id: "r3", value: { text: "from elsewhere" } },
  ])
  assert.deepEqual(shown(bare), ["user: from elsewhere"])
})

test("the background line is the latest agent.background: it replaces what was there, [] is none", () => {
  let s = reduceConversation(initialState, ev({ verb: "activity", kind: "ext" }))
  assert.equal(s.background, undefined, "the host never said")
  s = reduce(s, [
    {
      verb: "activity",
      kind: "agent.background",
      value: {
        tasks: [
          { id: "t1", label: "Run the build", kind: "shell", state: "running" },
          { id: "t2", label: "Watch the logs", kind: "monitor", state: "paused" },
          { nonsense: true },
        ],
      },
    },
  ])
  assert.deepEqual(
    s.background?.map((t) => `${t.id} ${t.label} ${t.kind} ${t.state}`),
    ["t1 Run the build shell running", "t2 Watch the logs monitor paused"],
  )
  s = reduce(s, [
    {
      verb: "activity",
      kind: "agent.background",
      value: { tasks: [{ id: "t2", label: "Watch the logs", kind: "monitor", state: "running" }] },
    },
  ])
  assert.deepEqual(
    s.background?.map((t) => t.id),
    ["t2"],
    "the latest replaces, it does not add",
  )
  s = reduce(s, [{ verb: "activity", kind: "agent.background", value: { tasks: [] } }])
  assert.deepEqual(s.background, [])
})

test("a run the agent started by itself has no owner message and says who started it and why", () => {
  const s = reduce(initialState, [
    {
      verb: "run.start",
      run_id: "r9",
      meta: {
        origin: "runner",
        started_by: "agent",
        auto: "The agent picked up a finished task.",
        cause: 'Background command "Run the build" completed (exit code 0)',
      },
    },
    { verb: "message.start", run_id: "r9", role: "assistant", message_id: "a" },
    ...text("r9", "p1", "The build passed.", "a"),
    ...text("r9", "p2", " All green.", "a"),
  ])
  assert.deepEqual(shown(s), ["agent: The build passed. All green."])
  assert.deepEqual(s.agentRuns?.r9, {
    auto: "The agent picked up a finished task.",
    cause: 'Background command "Run the build" completed (exit code 0)',
    first: "r9:p1",
  })
  assert.equal(s.run, "r9", "busy like any run")
  const owner = reduce(initialState, [
    { verb: "run.start", run_id: "r10", meta: { request_id: "q" } },
    ...text("r10", "p1", "hi"),
  ])
  assert.equal(owner.agentRuns, undefined, "a run the owner started is not one")
})

test("a late attach reads the background line and an agent's own run from history", async () => {
  const host = fakeHost()
  const first = open(host)
  await first.start()
  host.publish([
    { verb: "run.start", run_id: "ra", meta: { started_by: "agent", cause: "A monitor fired" } },
    { verb: "message.start", run_id: "ra", role: "assistant", message_id: "m" },
    { verb: "part.start", run_id: "ra", part_id: "p", kind: "text", message_id: "m" },
    { verb: "part.end", run_id: "ra", part_id: "p", final: { text: "Looked at it." } },
    { verb: "message.end", run_id: "ra", message_id: "m" },
    {
      verb: "activity",
      run_id: "",
      kind: "agent.background",
      value: { tasks: [{ id: "b", label: "Run the build", kind: "shell", state: "running" }] },
    },
    { verb: "run.finish", run_id: "ra" },
  ])
  const late = open(host)
  await late.start()
  await until(() => late.get().loaded && late.get().ids.length === 1)
  assert.deepEqual(
    late.get().background?.map((t) => t.label),
    ["Run the build"],
  )
  assert.equal(late.get().agentRuns?.ra?.cause, "A monitor fired")
  assert.equal(late.get().agentRuns?.ra?.first, late.get().ids[0])
  first.dispose()
  late.dispose()
})

test("send now: one turn with delivery now goes into the running run, which goes on", async () => {
  const host = fakeHost()
  host.steer(true)
  // The agent works until told otherwise.
  host.script((run) => [
    { verb: "message.start", run_id: run, role: "assistant", message_id: "a" },
    { verb: "part.start", run_id: run, part_id: "p1", kind: "text", message_id: "a" },
    { verb: "part.end", run_id: run, part_id: "p1", final: { text: "On it." } },
    { verb: "message.end", run_id: run, message_id: "a" },
  ])
  const store = open(host)
  await store.start()
  await until(() => store.get().steer === true)
  assert.equal(await store.send("build it"), true)
  await until(() => store.get().ids.length === 2)
  const run = store.get().run
  assert.ok(run)
  assert.deepEqual(await store.trySend("queued, not now"), { ok: false, reason: "running", message: "" })
  const sent = await store.trySend("and test it", { now: true })
  assert.deepEqual(sent, { ok: true, run })
  const turns = host.requests.filter((r) => r.method === "POST" && r.path.endsWith("/turns"))
  assert.equal(turns.length, 2)
  assert.equal((turns[1]?.body as { delivery?: string } | undefined)?.delivery, "now")
  await until(() => host.conversation().log.some((e) => e.kind === "chat.steer"))
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(shown(store.get()), ["user: build it", "agent: On it.", "user: and test it"], "once, in the run")
  assert.equal(store.get().run, run, "the run is not stopped")
  host.publish([{ verb: "run.finish", run_id: run as string }])
  await until(() => store.get().run === null)
  // With no run going, now is an ordinary turn.
  const after = await store.trySend("after", { now: true })
  assert.equal(after.ok && after.run !== run, true)
  store.dispose()
})

test("send now where the host cannot: refused locally, or by the host with steer_unsupported", async () => {
  const host = fakeHost()
  host.steer(false)
  host.script((run) => [{ verb: "message.start", run_id: run, role: "assistant", message_id: "a" }])
  const store = open(host)
  await store.start()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(store.get().steer, false)
  await store.send("work")
  await until(() => store.get().run !== null)
  const before = host.requests.length
  const local = await store.trySend("now please", { now: true })
  assert.equal(!local.ok && local.reason, "unsupported")
  assert.equal(host.requests.length, before, "nothing was posted")
  // The host said it could, then could not.
  host.steer(true)
  const s2 = open(host)
  await s2.start()
  await until(() => s2.get().steer === true && s2.get().run !== null)
  await s2.takeover()
  host.steer(false)
  const refused = await s2.trySend("now please", { now: true, queued: true })
  assert.equal(!refused.ok && refused.reason, "unsupported")
  assert.equal(s2.get().error, "", "a queue explains it beside itself")
  assert.ok(!shown(s2.get()).includes("user: now please"), "the refused message is taken back")
  store.dispose()
  s2.dispose()
})

test("an older host without GET /conversations/{id}: no send now", async () => {
  const host = fakeHost()
  const store = open(host)
  await store.start()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(store.get().steer, false)
  store.dispose()
})
