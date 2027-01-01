import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  getSendRequest,
  registerSendTargets,
  type SendTarget,
  sendConfirmed,
  sendDestinationsFor,
  sendTargetsFor,
} from "../sdk/send-targets.ts"

// Stub targets only: nothing here reaches an agent.
const obj = { kind: "tether.session", id: "worker.mz0aaaa1bbbb2c", title: "worker · Sample track" }
const ref = "tether.session:worker.mz0aaaa1bbbb2c"

function stub(label: string) {
  const sent: unknown[] = []
  const target: SendTarget = { id: label, label, detail: "Sample service", send: async (o) => void sent.push(o) }
  return { target, sent }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe("Send to… sends only once the owner confirms", () => {
  it("refuses a pending send after its provider is replaced, even by the same destination ID", async () => {
    const first = stub("inbox")
    const next = stub("inbox")
    const off = registerSendTargets(() => [first.target])
    const [held] = sendTargetsFor(obj)
    const pending = sendConfirmed(obj, held, ref)
    off()
    const stop = registerSendTargets(() => [next.target])
    try {
      getSendRequest()?.answer(true)
      assert.equal(await pending, false)
      assert.deepEqual(first.sent, [])
      assert.deepEqual(next.sent, [])
      const fresh = sendConfirmed(obj, sendTargetsFor(obj)[0], ref)
      getSendRequest()?.answer(true)
      assert.equal(await fresh, true)
      assert.deepEqual(next.sent, [obj])
    } finally {
      stop()
    }
  })

  it("sends on Send, and says so", async () => {
    const { target, sent } = stub("worker")
    const notes: string[] = []
    const done = sendConfirmed(obj, target, ref, (m) => notes.push(m))
    await tick()
    const req = getSendRequest()
    assert.ok(req, "a confirmation is waiting")
    assert.equal(sent.length, 0, "nothing sent before the owner answers")
    assert.equal(req.target.label, "worker")
    assert.equal(req.ref, ref)
    req.answer(true)
    assert.equal(await done, true)
    assert.deepEqual(sent, [obj])
    assert.deepEqual(notes, ["Sent to worker"])
    assert.equal(getSendRequest(), null)
  })

  it("sends nothing on Cancel", async () => {
    const { target, sent } = stub("worker")
    const done = sendConfirmed(obj, target, ref)
    await tick()
    getSendRequest()?.answer(false)
    assert.equal(await done, false)
    assert.equal(sent.length, 0)
    assert.equal(getSendRequest(), null)
  })

  it("a second request cancels the first, which sends nothing", async () => {
    const a = stub("first")
    const b = stub("second")
    const first = sendConfirmed(obj, a.target, ref)
    await tick()
    const second = sendConfirmed(obj, b.target, ref)
    await tick()
    assert.equal(await first, false)
    assert.equal(getSendRequest()?.target.label, "second")
    getSendRequest()?.answer(true)
    assert.equal(await second, true)
    assert.equal(a.sent.length, 0)
    assert.equal(b.sent.length, 1)
  })

  it("each request is its own, so the dialog starts every one on Cancel", async () => {
    const a = stub("first")
    const b = stub("second")
    const first = sendConfirmed(obj, a.target, ref)
    await tick()
    const reqA = getSendRequest()
    const second = sendConfirmed(obj, b.target, ref)
    await tick()
    const reqB = getSendRequest()
    assert.ok(
      reqA && reqB && reqA !== reqB,
      "a replacement is a new request (the dialog refocuses Cancel on a new one)",
    )
    reqB?.answer(true)
    assert.equal(await second, true)
    const third = sendConfirmed(obj, b.target, ref)
    await tick()
    const reqC = getSendRequest()
    assert.ok(reqC && reqC !== reqB, "one opened right after a Send is new too")
    reqC?.answer(false)
    assert.equal(await third, false)
    assert.equal(await first, false)
  })

  it("a late answer to a replaced request does nothing", async () => {
    const a = stub("first")
    const b = stub("second")
    void sendConfirmed(obj, a.target, ref)
    await tick()
    const stale = getSendRequest()
    const second = sendConfirmed(obj, b.target, ref)
    await tick()
    stale?.answer(true)
    assert.equal(getSendRequest()?.target.label, "second", "the replacement is still waiting")
    assert.equal(a.sent.length, 0)
    getSendRequest()?.answer(false)
    assert.equal(await second, false)
  })

  it("a failed send says why and reports false", async () => {
    const target: SendTarget = {
      id: "busy",
      label: "busy",
      send: async () => {
        throw new Error("The agent is busy with a turn.")
      },
    }
    const notes: string[] = []
    const done = sendConfirmed(obj, target, ref, (m) => notes.push(m))
    await tick()
    getSendRequest()?.answer(true)
    assert.equal(await done, false)
    assert.deepEqual(notes, ["The agent is busy with a turn."])
  })
})

describe("send targets", () => {
  it("come from every provider, a failing one ignored, and go when unregistered", () => {
    const off1 = registerSendTargets((o) => (o.kind === "tether.session" ? [stub("worker").target] : []))
    const off2 = registerSendTargets(() => {
      throw new Error("broken provider")
    })
    const off3 = registerSendTargets(() => [stub("new session").target])
    assert.deepEqual(
      sendTargetsFor(obj).map((t) => t.label),
      ["worker", "new session"],
    )
    assert.deepEqual(
      sendTargetsFor({ kind: "path", id: "/data/example/a.md" }).map((t) => t.label),
      ["new session"],
    )
    off1()
    off2()
    off3()
    off3()
    assert.deepEqual(sendTargetsFor(obj), [])
  })
})

describe("destinations are told apart by provider and target id", () => {
  it("two providers offering one id are two destinations; a provider's repeated id keeps its first", () => {
    const mk = (label: string): SendTarget => ({ id: "inbox", label, send: async () => {} })
    const offA = registerSendTargets(() => [mk("A")])
    const offB = registerSendTargets(() => [mk("B"), mk("B again")])
    try {
      const d = sendDestinationsFor(obj)
      assert.deepEqual(
        d.map((x) => x.target.label),
        ["A", "B"],
      )
      assert.notEqual(d[0].identity, d[1].identity)
      assert.deepEqual(
        sendTargetsFor(obj).map((t) => t.label),
        ["A", "B"],
      )
      offA()
      assert.equal(sendDestinationsFor(obj)[0].identity, d[1].identity, "B keeps its identity when A goes")
    } finally {
      offA()
      offB()
    }
  })
})
