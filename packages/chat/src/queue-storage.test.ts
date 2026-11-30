import assert from "node:assert/strict"
import { test } from "node:test"
import { localQueueStorage, queuedSessions } from "./queue-storage.ts"

function memoryStorage() {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  }
}

const msg = (text: string) => ({ id: `id-${text}`, text })

test("a queue is kept per session and listed until it is empty", () => {
  const ls = memoryStorage()
  const a = { base: "/api/m/chat/h/chat/v1", session: "a", historyRuns: 13 }
  const b = { base: "/other/v1", session: "b", historyRuns: 4 }
  assert.equal(localQueueStorage(a, ls).save([msg("one"), msg("two")]), true)
  localQueueStorage(b, ls).save([msg("three")])
  assert.deepEqual(localQueueStorage(a, ls).load(), [msg("one"), msg("two")])
  assert.deepEqual(localQueueStorage(b, ls).load(), [msg("three")])
  assert.deepEqual(queuedSessions(ls), [a, b])
  localQueueStorage(a, ls).save([])
  assert.deepEqual(queuedSessions(ls), [b])
  assert.deepEqual(localQueueStorage(a, ls).load(), [])
})

test("storage that is off, full or holds something else never breaks the queue", () => {
  const ls = memoryStorage()
  ls.setItem("chat.queue.broken", "{not json")
  ls.setItem("chat.queue.empty", JSON.stringify({ base: "b", session: "s", items: [] }))
  ls.setItem("chat.queue.old", JSON.stringify({ base: "b", session: "o", items: ["no id"] }))
  ls.setItem("chat.draft.s", "a draft")
  assert.deepEqual(queuedSessions(ls), [{ base: "b", session: "o", historyRuns: 13 }])
  assert.deepEqual(localQueueStorage({ base: "b", session: "o", historyRuns: 1 }, ls).load(), [])
  const full = {
    ...memoryStorage(),
    setItem: () => {
      throw new Error("QuotaExceededError")
    },
  }
  const kept = localQueueStorage({ base: "b", session: "s", historyRuns: 1 }, full)
  assert.equal(kept.save([msg("still queued in this page")]), false)
  assert.deepEqual(kept.load(), [])
  const off = localQueueStorage({ base: "b", session: "s", historyRuns: 1 }, undefined)
  assert.equal(off.save([msg("x")]), false)
  assert.equal(off.load(), undefined)
  assert.deepEqual(queuedSessions(undefined), [])
})

test("sending is locked per session where the page has Web Locks", async () => {
  const names: string[] = []
  const locks = {
    request: <T>(name: string, fn: () => Promise<T>) => {
      names.push(name)
      return fn()
    },
  }
  const at = { base: "/b", session: "s", historyRuns: 1 }
  assert.equal(await localQueueStorage(at, memoryStorage(), locks).exclusive?.(async () => 7), 7)
  assert.deepEqual(names, ["chat.queue./b:s"])
  assert.equal(await localQueueStorage(at, memoryStorage(), undefined).exclusive?.(async () => 8), 8)
})
