import assert from "node:assert/strict"
import test from "node:test"
import { call } from "../sdk/runtime.ts"
import { availableSources, createRequestLoader, type RequestSource } from "./request-loader.ts"

const pendingUntilAbort = (signal: AbortSignal) =>
  new Promise<void>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
  })

test("healthy sources render before an unreachable source times out; overlapping refreshes share one batch", async () => {
  let healthy = false
  let starts = 0
  let aborted = false
  let failed: number[] = []
  let settled = 0
  const loader = createRequestLoader(
    [
      {
        load: async () => {
          healthy = true
        },
      },
      {
        load: async (signal) => {
          starts++
          await pendingUntilAbort(signal).finally(() => {
            aborted = signal.aborted
          })
        },
      },
    ],
    (value) => {
      failed = value
    },
    () => {
      settled++
    },
    20,
  )
  const first = loader.refresh()
  assert.equal(loader.refresh(), first)
  await Promise.resolve()
  assert.equal(healthy, true)
  assert.equal(settled, 0)
  await first
  assert.equal(starts, 1)
  assert.equal(aborted, true)
  assert.deepEqual(failed, [1])
  assert.equal(settled, 1)
  loader.dispose()
})

test("a failed refresh retains existing entries; explicit retry updates results and clears the error", async () => {
  let entries = ["retained"]
  let refuse = true
  let failed: number[] = []
  let starts = 0
  const loader = createRequestLoader(
    [
      {
        load: async () => {
          starts++
          if (refuse) throw Error("503")
          entries = ["retained", "new"]
        },
      },
    ],
    (value) => {
      failed = value
    },
    () => {},
  )
  await loader.refresh()
  assert.deepEqual(entries, ["retained"])
  assert.deepEqual(failed, [0])
  refuse = false
  await loader.refresh()
  assert.equal(starts, 2)
  assert.deepEqual(entries, ["retained", "new"])
  assert.deepEqual(failed, [])
  loader.dispose()
})

test("unmount aborts pending transport without notifying an obsolete window", async () => {
  let signal: AbortSignal | undefined
  let notifications = 0
  const loader = createRequestLoader(
    [
      {
        load: async (value) => {
          signal = value
          await pendingUntilAbort(value)
        },
      },
    ],
    () => {
      notifications++
    },
    () => {
      notifications++
    },
  )
  const pending = loader.refresh()
  loader.dispose()
  await pending
  assert.equal(signal?.aborted, true)
  assert.equal(notifications, 0)
  await loader.refresh()
  assert.equal(notifications, 0)
})

test("SDK call forwards cancellation to fetch and retains existing JSON/error contracts", async (context) => {
  const controller = new AbortController()
  context.mock.method(globalThis, "fetch", async (_path: string, options: RequestInit) => {
    assert.equal(options.signal, controller.signal)
    await pendingUntilAbort(options.signal as AbortSignal)
    return new Response()
  })
  const pending = call("GET", "/fixture", undefined, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: "AbortError" })
  context.mock.restoreAll()
  context.mock.method(globalThis, "fetch", async (_path: string, options: RequestInit) => {
    assert.equal(options.body, JSON.stringify({ value: true }))
    return new Response('{"error":"fixture unavailable"}', { status: 503 })
  })
  await assert.rejects(call("POST", "/fixture", { value: true }), { message: "fixture unavailable", status: 503 })
})

// The sources the Requests window knows: the core's cards, the chat module's seat approvals and
// the align module's proposals. `fail` makes a source answer as a failure (a 404 from a module
// that is present, a 5xx, the network).
function sources(asked: string[], fail: string[] = []): RequestSource[] {
  const source = (name: string, module?: string): RequestSource => ({
    name,
    module,
    load: async () => {
      asked.push(name)
      if (fail.includes(name)) throw new Error(`${name} failed`)
    },
  })
  return [source("Cards"), source("Seat approvals", "chat"), source("Align", "align")]
}

async function run(list: RequestSource[]) {
  let failed: string[] = []
  const loader = createRequestLoader(
    list,
    (indexes) => {
      failed = indexes.map((i) => list[i]?.name ?? "?")
    },
    () => {},
  )
  await loader.refresh()
  loader.dispose()
  return failed
}

test("an app with only the approvals module asks neither chat nor align, and shows no error", async () => {
  const asked: string[] = []
  const failed = await run(availableSources(sources(asked, ["Seat approvals", "Align"]), ["approvals"]))
  assert.deepEqual(asked, ["Cards"])
  assert.deepEqual(failed, [])
})

test("a module the app has that fails is still an error", async () => {
  const asked: string[] = []
  const failed = await run(availableSources(sources(asked, ["Align"]), ["approvals", "align"]))
  assert.deepEqual(asked.sort(), ["Align", "Cards"])
  assert.deepEqual(failed, ["Align"])
})

test("with the app's modules unknown, every source is asked", () => {
  assert.equal(availableSources(sources([]), undefined).length, 3)
})
