import assert from "node:assert/strict"
import test from "node:test"
import {
  copyLinkFor,
  itemPath,
  itemTarget,
  linkFromLocation,
  parseCiteRef,
  parseItemPath,
  REF_PREFIXES,
} from "./links.ts"

test("a link to an item escapes its kind and its id, slashes and all", () => {
  assert.equal(itemPath("notes.note", "daily/2026-12-01.md"), "/o/notes.note/daily%2F2026-12-01.md")
  assert.equal(itemPath("torque.task", "T-1 #2"), "/o/torque.task/T-1%20%232")
  assert.deepEqual(itemTarget("drafts.draft", "d1"), { type: "route", to: "/o/drafts.draft/d1" })
})

test("an item path reads back the same, escaped or written with its slashes", () => {
  const want = { kind: "notes.note", id: "daily/2026-12-01.md" }
  assert.deepEqual(parseItemPath("/o/notes.note/daily%2F2026-12-01.md"), want)
  assert.deepEqual(parseItemPath("/o/notes.note/daily/2026-12-01.md"), want)
  for (const [kind, id] of [
    ["path", "docs/a b.md#L3-9"],
    ["ops.workstream", "ws-1"],
    ["files.file", "100%"],
  ]) {
    assert.deepEqual(parseItemPath(itemPath(kind, id)), { kind, id })
  }
})

test("a path that is not a link to an item names none", () => {
  for (const p of [
    "/",
    "/o/",
    "/o/notes.note",
    "/o/notes.note/",
    "/o/Not.Kind/x",
    "/o/%E0%A4%A/x",
    "/x/notes.note/a",
    "/o/notes.note/%20",
  ]) {
    assert.equal(parseItemPath(p), null, p)
  }
})

test("a legacy ?cite= reference names the item by its prefix, its kind, or what the detector finds", () => {
  assert.deepEqual(parseCiteRef("notes:ideas/a.md"), { kind: "notes.note", id: "ideas/a.md" })
  assert.deepEqual(parseCiteRef("tracker.item:it-1"), { kind: "tracker.item", id: "it-1" })
  assert.deepEqual(parseCiteRef("tracker:t-1"), { kind: "tracker.list", id: "t-1" })
  assert.deepEqual(parseCiteRef("ops:ws-1"), { kind: "ops.workstream", id: "ws-1" })
  assert.deepEqual(parseCiteRef("files.file:docs/a.md"), { kind: "files.file", id: "docs/a.md" })
  // Torque's ids carry no prefix: the detector knows them.
  const detect = (t: string) => (t === "T-42" ? { kind: "torque.task", id: "T-42" } : null)
  assert.deepEqual(parseCiteRef("T-42", detect), { kind: "torque.task", id: "T-42" })
  assert.equal(parseCiteRef("T-42"), null)
  assert.equal(parseCiteRef("   "), null)
  assert.equal(parseCiteRef("https://example.com/a"), null)
  // Every prefix the page writes reads back.
  for (const [kind, prefix] of Object.entries(REF_PREFIXES)) {
    if (prefix) assert.deepEqual(parseCiteRef(`${prefix}x-1`), { kind, id: "x-1" }, kind)
  }
})

test("on boot, /o/ opens in place and ?cite= is replaced by its /o/ link", () => {
  assert.deepEqual(linkFromLocation({ pathname: "/o/notes.note/a%2Fb.md", search: "" }), {
    link: { kind: "notes.note", id: "a/b.md" },
  })
  assert.deepEqual(linkFromLocation({ pathname: "/", search: `?cite=${encodeURIComponent("notes:a/b.md")}` }), {
    link: { kind: "notes.note", id: "a/b.md" },
    replace: "/o/notes.note/a%2Fb.md",
  })
  // A ?cite= that names nothing is dropped; the rest of the address stays.
  assert.deepEqual(linkFromLocation({ pathname: "/", search: "?x=1&cite=%20", hash: "#h" }), {
    link: null,
    replace: "/?x=1#h",
  })
  assert.deepEqual(linkFromLocation({ pathname: "/", search: "" }), { link: null })
  assert.deepEqual(linkFromLocation({ pathname: "/", search: "?theme=dark" }), { link: null })
})

test("Copy link writes the item's /o/ link on this origin; a web address is its own link", () => {
  assert.equal(
    copyLinkFor({ kind: "notes.note", id: "daily/2026-12-01.md" }, "https://app.example"),
    "https://app.example/o/notes.note/daily%2F2026-12-01.md",
  )
  assert.equal(
    copyLinkFor({ kind: "forge.pr", id: "o/r#1", url: "https://example.com/o/r/pull/1" }, "https://app.example/"),
    "https://app.example/o/forge.pr/o%2Fr%231",
  )
  assert.equal(copyLinkFor({ kind: "ops.workstream", id: "ops.workstream:ws-1" }), "/o/ops.workstream/ws-1")
  assert.equal(
    copyLinkFor({ kind: "url", id: "x", url: "https://example.com/" }, "http://localhost"),
    "https://example.com/",
  )
})
