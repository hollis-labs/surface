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
  routeLink,
  safeExternal,
  watchLinkHistory,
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

test("Copy link writes the item's /o/ link on this origin for an in-app kind", () => {
  assert.equal(
    copyLinkFor({ kind: "notes.note", id: "daily/2026-12-01.md" }, "https://app.example"),
    "https://app.example/o/notes.note/daily%2F2026-12-01.md",
  )
  assert.equal(
    copyLinkFor({ kind: "drafts.draft", id: "d1" }, "https://app.example/"),
    "https://app.example/o/drafts.draft/d1",
  )
  assert.equal(copyLinkFor({ kind: "ops.workstream", id: "ops.workstream:ws-1" }), "/o/ops.workstream/ws-1")
  // A forge kind with no outside address known keeps its in-app link.
  assert.equal(
    copyLinkFor({ kind: "forge.pr", id: "o/r#1" }, "https://app.example"),
    "https://app.example/o/forge.pr/o%2Fr%231",
  )
  // An address that is not a web address is not an outside link.
  assert.equal(copyLinkFor({ kind: "notes.note", id: "a", url: "javascript:alert(1)" }), "/o/notes.note/a")
})

test("Copy link writes the outside address for a web page, a GitHub item, or anything with one", () => {
  const origin = "https://app.example"
  assert.equal(copyLinkFor({ kind: "url", id: "x", url: "https://example.com/" }, origin), "https://example.com/")
  assert.equal(copyLinkFor({ kind: "url", id: "https://example.com/p" }, origin), "https://example.com/p")
  assert.equal(
    copyLinkFor({ kind: "forge.pr", id: "o/r#1", url: "https://github.com/o/r/pull/1" }, origin),
    "https://github.com/o/r/pull/1",
  )
  assert.equal(
    copyLinkFor({ kind: "forge.commit", id: "o/r@abc", url: "https://github.com/o/r/commit/abc" }, origin),
    "https://github.com/o/r/commit/abc",
  )
  assert.equal(
    copyLinkFor({ kind: "registry.record", id: "r1", url: "http://records.example/r1" }, origin),
    "http://records.example/r1",
  )
})

test("a route is followed only when it is a link to an item of this app", () => {
  assert.deepEqual(routeLink("/o/notes.note/x"), { kind: "notes.note", id: "x" })
  assert.deepEqual(routeLink("/o/notes.note/a%2Fb.md"), { kind: "notes.note", id: "a/b.md" })
  for (const bad of [
    "//evil.example",
    "//evil.example/o/notes.note/x",
    "/\\evil",
    "/\\evil.example/o/notes.note/x",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "https://other.example/o/notes.note/x",
    "data:text/html,<script>alert(1)</script>",
    "o/notes.note/x",
    "/o/notes.note/x?y=1",
    "/o/notes.note/x#h",
    "/o/notes.note/a b",
    "/o/notes.note/a\\b",
    "/o/notes.note/a\tb",
    "/o/notes.note/a\u0000b",
    "/settings",
    "/",
    "",
    undefined,
    42,
  ]) {
    assert.equal(routeLink(bad), null, String(bad))
  }
})

test("an external open target opens only a web address", () => {
  assert.equal(safeExternal("https://example.com/a"), "https://example.com/a")
  assert.equal(safeExternal("http://example.com/"), "http://example.com/")
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "/o/notes.note/x",
    "//evil.example",
    "",
    null,
  ]) {
    assert.equal(safeExternal(bad), null, String(bad))
  }
})

test("Back, Forward and a page restored from the back/forward cache open the item the address names", () => {
  const target = new EventTarget()
  let path = "/o/notes.note/a.md"
  const opened: unknown[] = []
  const stop = watchLinkHistory(
    target,
    () => path,
    (l) => opened.push(l),
  )
  const pageshow = (persisted: boolean) => Object.assign(new Event("pageshow"), { persisted })
  target.dispatchEvent(pageshow(true))
  assert.deepEqual(opened, [{ kind: "notes.note", id: "a.md" }])
  // A first load is not a restore: boot opens it.
  target.dispatchEvent(pageshow(false))
  assert.equal(opened.length, 1)
  path = "/o/notes.note/b.md"
  target.dispatchEvent(new Event("popstate"))
  assert.deepEqual(opened[1], { kind: "notes.note", id: "b.md" })
  // An address that names no item opens nothing.
  path = "/"
  target.dispatchEvent(new Event("popstate"))
  target.dispatchEvent(pageshow(true))
  assert.equal(opened.length, 2)
  stop()
  path = "/o/notes.note/c.md"
  target.dispatchEvent(new Event("popstate"))
  assert.equal(opened.length, 2)
})
