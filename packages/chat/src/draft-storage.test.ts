import assert from "node:assert/strict"
import { test } from "node:test"
import { createSharedDraft } from "./draft-storage.ts"

/** A `localStorage` in memory, and a window whose storage events the test sends (another tab writing). */
function browser() {
  const data = new Map<string, string>()
  const ls = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
  const handlers = new Set<(e: StorageEvent) => void>()
  const events = {
    addEventListener: (_type: string, fn: (e: StorageEvent) => void) => void handlers.add(fn),
    removeEventListener: (_type: string, fn: (e: StorageEvent) => void) => void handlers.delete(fn),
  } as unknown as Pick<Window, "addEventListener" | "removeEventListener">
  /** Another tab changed `key`. */
  const otherTab = (key: string | null, value: string | null) => {
    if (key) value === null ? data.delete(key) : data.set(key, value)
    for (const fn of [...handlers]) fn({ key, newValue: value } as StorageEvent)
  }
  return { data, ls, events, otherTab, listening: () => handlers.size }
}

test("two composers on one session share the draft as it is typed, and a send empties both", () => {
  const b = browser()
  const draft = createSharedDraft("s1", b.ls, b.events)
  let one = "",
    two = ""
  const offOne = draft.subscribe(() => {
    one = draft.get()
  })
  const offTwo = draft.subscribe(() => {
    two = draft.get()
  })
  draft.set("hel")
  draft.set("hello")
  assert.equal(one, "hello")
  assert.equal(two, "hello")
  assert.equal(b.data.get("chat.draft.s1"), "hello", "kept under the same key as before")
  draft.set("")
  assert.equal(one, "")
  assert.equal(two, "")
  assert.equal(b.data.has("chat.draft.s1"), false, "an empty draft is not kept")
  offOne()
  offTwo()
  assert.equal(b.listening(), 0, "no storage listener is left behind")
})

test("a draft survives a reload, follows another tab, and sessions keep their own", () => {
  const b = browser()
  createSharedDraft("s1", b.ls, b.events).set("before the reload")
  const draft = createSharedDraft("s1", b.ls, b.events)
  assert.equal(draft.get(), "before the reload")
  const other = createSharedDraft("s2", b.ls, b.events)
  assert.equal(other.get(), "")

  let told = 0
  const off = draft.subscribe(() => told++)
  b.otherTab("chat.draft.s1", "typed in another tab")
  assert.equal(draft.get(), "typed in another tab")
  assert.equal(told, 1)
  b.otherTab("chat.draft.s2", "elsewhere")
  assert.equal(told, 1, "another session's draft is not this one's")
  b.otherTab("chat.draft.s1", null)
  assert.equal(draft.get(), "", "sent from another tab: empty here too")
  off()
  // Not listening: a change meanwhile is read when a composer subscribes again.
  b.data.set("chat.draft.s1", "while nobody listened")
  draft.subscribe(() => {})
  assert.equal(draft.get(), "while nobody listened")
})

test("with storage off the draft is still shared in the page", () => {
  const throwing = {
    getItem: () => {
      throw new Error("denied")
    },
    setItem: () => {
      throw new Error("denied")
    },
    removeItem: () => {
      throw new Error("denied")
    },
  }
  const draft = createSharedDraft("s1", throwing, undefined)
  let seen = ""
  draft.subscribe(() => {
    seen = draft.get()
  })
  draft.set("kept in the page")
  assert.equal(seen, "kept in the page")
})
