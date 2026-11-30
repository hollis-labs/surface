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

test("a queue is kept per session and listed until it is empty", () => {
  const ls = memoryStorage()
  const a = { base: "/api/m/chat/h/chat/v1", session: "a", historyRuns: 13 }
  const b = { base: "/other/v1", session: "b", historyRuns: 4 }
  localQueueStorage(a, ls).save(["one", "two"])
  localQueueStorage(b, ls).save(["three"])
  assert.deepEqual(localQueueStorage(a, ls).load(), ["one", "two"])
  assert.deepEqual(localQueueStorage(b, ls).load(), ["three"])
  assert.deepEqual(queuedSessions(ls), [a, b])
  localQueueStorage(a, ls).save([])
  assert.deepEqual(queuedSessions(ls), [b])
  assert.deepEqual(localQueueStorage(a, ls).load(), [])
})

test("storage that is off, full or holds something else never breaks the queue", () => {
  const ls = memoryStorage()
  ls.setItem("chat.queue.broken", "{not json")
  ls.setItem("chat.queue.empty", JSON.stringify({ base: "b", session: "s", items: [] }))
  ls.setItem("chat.draft.s", "a draft")
  assert.deepEqual(queuedSessions(ls), [])
  const full = {
    ...memoryStorage(),
    setItem: () => {
      throw new Error("QuotaExceededError")
    },
  }
  const kept = localQueueStorage({ base: "b", session: "s", historyRuns: 1 }, full)
  assert.doesNotThrow(() => kept.save(["still queued in this page"]))
  assert.deepEqual(kept.load(), [])
  const off = localQueueStorage({ base: "b", session: "s", historyRuns: 1 }, undefined)
  assert.doesNotThrow(() => off.save(["x"]))
  assert.deepEqual(off.load(), [])
  assert.deepEqual(queuedSessions(undefined), [])
})
