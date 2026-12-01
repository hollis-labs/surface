import assert from "node:assert/strict"
import test from "node:test"
import { createProposalRequests } from "../../../modules/align/web/request-model.ts"
import { createSeatApprovalRequests } from "../../../modules/chat/web/request-model.ts"
import { bindRequestSources, type RequestSourceContext, type RequestSourceDefinition } from "../sdk/requests.ts"
import type { ModuleWeb } from "../sdk/types.ts"
import { moduleApi } from "./moduleApi.ts"
import { createRequestLoader } from "./request-loader.ts"

const signal = () => new AbortController().signal
const fixture = (id: string, create: RequestSourceDefinition["create"]): RequestSourceDefinition => ({
  id,
  name: id,
  categories: ["approval"],
  changeTopics: ["fixture.changed"],
  create,
})
const context = (module: string): RequestSourceContext => ({
  api: moduleApi(module),
  desk: {} as RequestSourceContext["desk"],
  getSetting: () => undefined,
  notify: () => {},
})

test("core-only and unselected compiled contributions never acquire an optional module API", () => {
  const source = fixture("requests", () => {
    throw Error("must not instantiate")
  })
  const modules: Record<string, ModuleWeb> = { optional: { views: {}, requestSources: [source] } }
  const forbidden = () => {
    throw Error("must not bind")
  }
  assert.deepEqual(bindRequestSources({}, ["optional"], forbidden), [])
  assert.deepEqual(bindRequestSources(modules, [], forbidden), [])
  assert.deepEqual(bindRequestSources(modules, ["surface"], forbidden), [])
})

test("registered source load and action use owning API and forward abort; source keys are module qualified", async (t) => {
  const calls: { path: string; method: string; signal?: AbortSignal | null }[] = []
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    calls.push({ path, method: options.method ?? "", signal: options.signal })
    return Response.json([])
  })
  const source = fixture("requests", ({ api }) => ({
    Renderer: () => null,
    load: async (signal) => {
      await api.get("pending", { signal })
      return [
        {
          id: "fixture:1",
          category: "approval",
          title: "Fixture",
          agent: "Agent",
          ageText: "",
          done: false,
          actions: [
            {
              id: "answer",
              label: "Answer",
              run: async () => {
                await api.post("answer", { id: 1 })
              },
            },
          ],
        },
      ]
    },
  }))
  const [bound] = bindRequestSources({ fixture: { views: {}, requestSources: [source] } }, ["fixture"], moduleApi)
  assert.equal(bound.key, "fixture:requests")
  const session = bound.create({ ...context("surface"), api: bound.api })
  const abort = signal()
  const [item] = await session.load(abort)
  await item.actions[0].run()
  assert.deepEqual(
    calls.map(({ path, method }) => ({ path, method })),
    [
      { path: "/api/m/fixture/pending", method: "GET" },
      { path: "/api/m/fixture/answer", method: "POST" },
    ],
  )
  assert.equal(calls[0].signal, abort)
})

test("Align preserves attribution, IDs, domain status, decisions, notes and expansion target", async (t) => {
  const writes: { path: string; body: unknown }[] = []
  const raw = {
    id: "plan/1",
    title: "A plan",
    subtype: "triage",
    summary: "Move work",
    proposed_by: "Planner",
    created_at: "2026-01-01T00:00:00Z",
    status: "proposed",
    rev: 3,
  }
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (options.method === "GET") return Response.json([raw])
    writes.push({ path, body: JSON.parse(String(options.body)) })
    return Response.json({})
  })
  const requests = createProposalRequests(context("align"))
  const [item] = await requests.load(signal())
  assert.equal(item.id, "proposal:plan/1")
  assert.equal(item.agent, "Planner")
  assert.equal(item.status, "proposed")
  assert.equal(item.done, false)
  assert.equal(item.bulkAction, undefined)
  assert.deepEqual(item.ref, { kind: "align.proposal", id: "plan/1" })
  assert.deepEqual(item.expanded?.target?.options, { args: { proposal: "plan/1" } })
  for (const action of item.actions) await action.run()
  await requests.sendNote(item, "Please revise")
  assert.deepEqual(
    writes.map((w) => w.body),
    [
      { decision: "approved", decided_by: "owner" },
      { decision: "changes_requested", decided_by: "owner" },
      { decision: "parked", decided_by: "owner" },
      { decision: "changes_requested", note: "Please revise", decided_by: "owner" },
    ],
  )
  assert(writes.every((w) => w.path === "/api/m/align/proposals/plan%2F1/decide"))
  for (const status of ["approved", "changes_requested", "parked"]) {
    raw.status = status
    const [done] = await requests.load(signal())
    assert.equal(done.status, status)
    assert.equal(done.done, true)
    assert.equal(done.held, status === "parked")
    assert.deepEqual(done.actions, [])
  }
})

const seat = {
  session: "s",
  seat: "worker",
  seat_name: "Worker",
  title: "Task",
  conversation_id: "c1",
  approval_id: "a1",
  tool: "write",
  input: { file: "example.txt" },
  standing: true,
}

test("chat reads live names, retains async answers, preserves scope and only offers standing when allowed", async (t) => {
  let name = "Builder"
  const writes: unknown[] = []
  t.mock.method(globalThis, "fetch", async (_path: string, options: RequestInit) => {
    if (options.method === "GET")
      return Response.json({ approvals: [seat, { ...seat, approval_id: "a2", standing: false }] })
    writes.push(JSON.parse(String(options.body)))
    return Response.json({ results: [] })
  })
  const requests = createSeatApprovalRequests({ ...context("chat"), getSetting: () => ({ worker: name }) })
  let items = await requests.load(signal())
  assert.equal(items[0].id, "seat:c1:a1")
  assert.equal(items[0].agent, "Builder · Task")
  assert.equal(items[0].bulkAction, "approve")
  assert.equal(
    items[1].actions.some((a) => a.id === "session"),
    false,
  )
  name = "Renamed"
  items = await requests.load(signal())
  assert.equal(items[0].agent, "Renamed · Task")
  await items[0].actions.find((a) => a.id === "session")?.run()
  await items[1].actions.find((a) => a.id === "deny")?.run()
  assert.deepEqual(writes, [
    { approvals: [{ conversation_id: "c1", approval_id: "a1" }], decision: "allow", scope: "conversation" },
    { approvals: [{ conversation_id: "c1", approval_id: "a2" }], decision: "deny", scope: "once" },
  ])
  const done = await requests.load(signal())
  assert.equal(done.length, 2)
  assert(done.every((i) => i.done && i.actions.length === 0 && !i.bulkAction))
  assert.equal(done.find((i) => i.id === "seat:c1:a1")?.outcomeText, "Approved for session")
  requests.dispose()
  assert.deepEqual(await requests.load(signal()), [])
})

test("failed chat answer stays pending and can be retried; successful once answer is retained", async (t) => {
  let fail = true
  const messages: string[] = []
  t.mock.method(globalThis, "fetch", async (_path: string, options: RequestInit) => {
    if (options.method === "GET") return Response.json({ approvals: [seat] })
    const body = JSON.parse(String(options.body))
    assert.equal(body.scope, "once")
    return Response.json({ results: [{ approval_id: "a1", error: fail ? "unavailable" : undefined }] })
  })
  const requests = createSeatApprovalRequests({ ...context("chat"), notify: (message) => messages.push(message) })
  let [item] = await requests.load(signal())
  await assert.rejects(item.actions[0].run(), /unavailable/)
  assert.deepEqual(messages, [])
  ;[item] = await requests.load(signal())
  assert.equal(item.done, false)
  fail = false
  await item.actions[0].run()
  assert.equal((await requests.load(signal()))[0].done, true)
  assert.equal(messages.length, 1)
})

test("source failure leaves healthy requests usable; abort reaches both module APIs and disposal is quiet", async (t) => {
  let hang = false
  const signals: AbortSignal[] = []
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (hang) {
      const signal = options.signal as AbortSignal
      signals.push(signal)
      await new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      )
    }
    return path.includes("align")
      ? Response.json({ error: "down" }, { status: 503 })
      : Response.json({ approvals: [seat] })
  })
  const chat = createSeatApprovalRequests(context("chat"))
  const align = createProposalRequests(context("align"))
  let chatCount = 0
  let failures: number[] = []
  let notifications = 0
  const loader = createRequestLoader(
    [
      {
        load: async (s) => {
          chatCount = (await chat.load(s)).length
        },
      },
      {
        load: async (s) => {
          await align.load(s)
        },
      },
    ],
    (failed) => {
      failures = failed
      notifications++
    },
    () => {
      notifications++
    },
  )
  await loader.refresh()
  assert.equal(chatCount, 1)
  assert.deepEqual(failures, [1])
  hang = true
  const before = notifications
  const pending = loader.refresh()
  loader.dispose()
  chat.dispose()
  await pending
  assert.equal(signals.length, 2)
  assert(signals.every((s) => s.aborted))
  assert.equal(notifications, before)
})
