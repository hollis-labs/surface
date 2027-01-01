import assert from "node:assert/strict"
import test from "node:test"
import { createKeyedRead } from "./sdk/read.ts"
import { collectionReference, createSelectionSession, type SelectionRule } from "./sdk/selection.ts"
import { getSendRequest, registerSendTargets } from "./sdk/send-targets.ts"

test("reader and capture share selection, owner rules and one consent per live destination", async (t) => {
  const review: SelectionRule = {
    owner: "owner",
    id: "review",
    priority: 1,
    when: { classification: "article", mode: "read", project: "one" },
    menu: "reading",
    target: "review",
    reason: "Read here",
  }
  const fallback: SelectionRule = {
    owner: "module",
    id: "pad",
    priority: 99,
    when: {},
    menu: "default",
    target: "pad",
    reason: "Default",
  }
  const input = {
    project: "one",
    source: "reader",
    mode: "read",
    revision: 1,
    object: { kind: "link", id: "fixture:item-A" },
  }
  let classifications = 0
  let allowed = true
  const sent: string[] = []
  const reminders: string[] = []
  const session = createSelectionSession({
    menus: { reading: ["open", "send", "copy", "pin"], default: ["pin", "copy", "open", "send"] },
    fallback: "default",
    rules: [fallback],
    classify: (o) => {
      classifications++
      return o.kind === "link" ? "article" : o.kind
    },
    allowed: () => allowed,
    remind: (s) => reminders.push(s.project),
  })
  t.after(session.dispose)
  const register = () =>
    registerSendTargets(() =>
      ["pad", "review"].map((id) => ({
        id,
        label: id,
        send: async () => {
          sent.push(id)
        },
      })),
    )
  const off = register()
  t.after(off)
  let reader = session.getSnapshot()
  let capture = session.getSnapshot()
  session.subscribe(() => {
    reader = session.getSnapshot()
  })
  session.subscribe(() => {
    capture = session.getSnapshot()
  })
  session.select(input)
  session.setRules([fallback, review])
  const action = session.getSnapshot()
  assert.ok(action)
  assert.equal(reader, capture)
  assert.equal(action.menu, "reading")
  assert.equal(action.match?.reason, "Read here")
  assert.equal(action.places[1], "send")
  const cancelled = action.send()
  getSendRequest()?.answer(false)
  assert.equal((await cancelled).status, "cancelled")
  const success = action.send()
  assert.equal((await action.send()).status, "failed")
  getSendRequest()?.answer(true)
  assert.equal((await success).status, "done")
  const pending = action.send()
  session.select({ ...input, mode: "edit" })
  getSendRequest()?.answer(true)
  assert.equal((await pending).status, "failed")
  session.select(input)
  session.select(input)
  assert.equal(classifications, 1)
  assert.deepEqual(reminders, ["one"])
  const retained = session.getSnapshot()
  off()
  assert.equal(session.getSnapshot()?.suggested, undefined)
  assert.equal((await session.getSnapshot()?.send())?.status, "failed")
  const remove = register()
  t.after(remove)
  off()
  assert.equal((await retained?.send())?.status, "failed")
  const revoked = session.getSnapshot()?.send()
  allowed = false
  getSendRequest()?.answer(true)
  assert.equal((await revoked)?.status, "failed")
  session.select({ ...input, project: "two" })
  assert.equal(session.getSnapshot()?.menu, "default")
  assert.deepEqual(reminders, ["one"])
  session.select({ ...input, object: { kind: "text", id: "fixture:item-B" } })
  assert.equal(session.getSnapshot()?.classification, "text")
  session.undo()
  session.select(input)
  assert.equal(session.getSnapshot()?.match?.id, "pad")
  assert.deepEqual(sent, ["review"])
})
test("a frozen subset stays distinct from a live collection", () => {
  const obj = { kind: "collection", id: "fixture:pad" }
  const ids = ["fixture:item-A"]
  const selected = collectionReference(obj, ids)
  ids.push("fixture:item-B")
  assert.deepEqual(selected.meta?.selection, { kind: "subset", ids: ["fixture:item-A"] })
  assert.deepEqual(collectionReference(obj).meta?.selection, { kind: "live" })
  assert.throws(() => collectionReference(obj, []))
})
test("a delayed reply cannot overwrite selection or recovery", async () => {
  const old = Promise.withResolvers<string>()
  let fail = true
  const read = createKeyedRead(async (key: string) => {
    if (key === "old") return old.promise
    if (fail) throw Error("offline")
    return key
  })
  const pending = read.select("old")
  await read.select("new")
  assert.equal(read.getSnapshot()?.phase, "error")
  fail = false
  await read.refresh()
  old.resolve("old")
  await pending
  assert.deepEqual(read.getSnapshot(), { key: "new", phase: "ready", value: "new" })
  read.clear()
  await read.refresh()
  assert.equal(read.getSnapshot(), undefined)
})

import { bindColumns, savedColumns } from "./sdk/composition.ts"

test("saved slots migrate across hosts without carrying a private value", () => {
  const saved = JSON.parse(
    JSON.stringify(savedColumns({ main: [{ id: "entry", text: "private" }], side: [{ id: "restricted" }] })),
  )
  const editor = bindColumns(saved, (id) => (id === "entry" ? "Article" : "Owner only"))
  const reader = bindColumns(
    saved,
    (id) => (id === "entry" ? "A different article" : undefined),
    () => "Unavailable",
  )
  assert.deepEqual(editor.side, ["Owner only"])
  assert.deepEqual(reader, { main: ["A different article"], side: ["Unavailable"] })
  assert.throws(() => savedColumns({ ...saved, version: 2 }))
  assert.throws(() => savedColumns({ ...saved, side: ["entry"] }))
})

import type { ObjectActionContext } from "./sdk/objectActions"
import { bindSaveTargets } from "./sdk/save-targets.ts"
import type { ModuleAPI } from "./sdk/types"

test("Save as needs a selected module, preserves the written reference and refuses withdrawn consent", async () => {
  const saved: string[] = []
  const object = { kind: "article", id: "source:written" }
  const ctx = { notify: () => {} } as ObjectActionContext
  const binding = bindSaveTargets(
    {
      selected: {
        views: {},
        saveAs: {
          id: "save",
          label: "Local",
          when: (o) => o.kind === "article",
          save: async (_, ref) => {
            saved.push(ref)
          },
        },
      },
    },
    () => ({}) as ModuleAPI,
    (o) => o.id,
  )
  assert.deepEqual(binding.children({ ...object, kind: "unsupported" }), [])
  const save = binding.children(object)[0]
  assert.ok(save)
  const confirm = async () => {
    const result = save.run(object, ctx)
    await Promise.resolve()
    assert.equal(getSendRequest()?.ref, "source:written")
    return { result }
  }
  const first = await confirm()
  getSendRequest()?.answer(true)
  assert.equal((await first.result)?.status, "done")
  const second = await confirm()
  binding.dispose()
  getSendRequest()?.answer(true)
  assert.equal((await second.result)?.status, "failed")
  assert.deepEqual(saved, ["source:written"])
  assert.deepEqual(binding.children(object), [])
})
