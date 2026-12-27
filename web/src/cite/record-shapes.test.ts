// Templates against the records the server really sends. record-shapes.json was written by
// Surface's own module.Resolved.Entity(…, full) (module/artifacts.go, v0.38.0) for synthetic
// artifacts; the Files shapes below follow the files module's citeBody, citedBlock and fence.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import type { RefEntity } from "./core/index.ts"
import { contentSlots, isFileContent, recordText, resolveAgainst } from "./slots.ts"

const shapes = JSON.parse(readFileSync(new URL("./record-shapes.json", import.meta.url), "utf8")) as Record<
  string,
  RefEntity
>
const art = (name: string) => ({ kind: "artifact", canonical: (shapes[name] as RefEntity).url as string })

test("an HTML artifact: the page and its source, never its markup as the description", () => {
  const e = shapes["artifact-html"] as RefEntity
  assert.match(e.description ?? "", /<h1>/, "the server's description is the raw markup")
  const s = contentSlots(art("artifact-html"), e, e)
  assert.equal(s.content, "html")
  assert.ok(isFileContent(s))
  assert.equal(s.excerpt, undefined)
  assert.deepEqual(
    s.tabs?.map((t) => t.title),
    ["Page", "Source"],
  )
  const src = s.tabs?.[1]?.visual
  assert.ok(src?.type === "code" && src.code === "<!doctype html>\n<h1>Review</h1>", "Source is the file, unfenced")
})

test("a JSON artifact record keeps its Fields tab: the fence is unwrapped before parsing", () => {
  const e = shapes["artifact-json"] as RefEntity
  const s = contentSlots(art("artifact-json"), e, e)
  assert.equal(s.content, "json")
  assert.deepEqual(
    s.tabs?.map((t) => t.title),
    ["Fields", "JSON"],
  )
  assert.equal(s.tabs?.[0]?.fields, '{"id":"scout","max_sessions":4}')
})

test("a truncated code artifact: the whole text in the Code view, the note after it dropped", () => {
  const e = shapes["artifact-go-truncated"] as RefEntity
  const s = contentSlots(art("artifact-go-truncated"), e, e)
  assert.equal(s.content, "code")
  const v = s.tabs?.[0]?.visual
  assert.ok(v?.type === "code" && v.code === "package main\n\nfunc main() {}" && v.lang === "go" && v.start === 1)
  assert.deepEqual(recordText(e.body), { text: "package main\n\nfunc main() {}", lang: "go", truncated: true })
})

test("a Markdown artifact: rendered, its relative links resolved against the artifact", () => {
  const e = shapes["artifact-md"] as RefEntity
  const s = contentSlots(art("artifact-md"), e, e)
  assert.equal(s.content, "markdown")
  const doc = s.tabs?.[0]?.visual
  assert.ok(doc?.type === "markdown" && doc.base === e.url)
  assert.equal(
    resolveAgainst("guide.md", e.url as string),
    "https://artifacts.example.com/a/project/x/2026-01-01-docs/v1/guide.md",
  )
  assert.equal(resolveAgainst("#top", e.url as string), "#top")
  assert.equal(resolveAgainst("https://other.example/x", e.url as string), "https://other.example/x")
})

test("an artifact with no extension takes its type from the record's fence", () => {
  const e = shapes["artifact-json"] as RefEntity
  const bare = { kind: "artifact", canonical: "artifact:project/x/2026-01-01-cfg/v1" }
  const s = contentSlots(bare, { ...e, fields: [] }, { ...e, fields: [] })
  assert.equal(s.content, "json")
})

// The files module: citeBody = cited block + "**The file**" + fence(rel, text) [+ the rest note].
const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
const citedBody = [
  "**Cited: line 12 to 13**",
  "",
  "```",
  "  11  line 11",
  "▌ 12  line 12",
  "▌ 13  line 13",
  "  14  line 14",
  "```",
  "",
  "**The file**",
  "",
  "```ts",
  ...lines,
  "```",
].join("\n")

test("a cited Files record: the Code view is the whole file, the cited lines marked in place", () => {
  const ref = { kind: "path", canonical: "web/src/a.ts:12-13" }
  const preview = { kind: "text" as const, lines: lines.slice(10, 14), start: 11, markStart: 12, markEnd: 13 }
  const e: RefEntity = { title: "a.ts", preview, fields: [{ label: "Path", value: "web/src/a.ts", mono: true }] }
  const s = contentSlots(ref, e, { ...e, body: citedBody })
  const full = s.tabs?.[0]?.visual
  assert.ok(full?.type === "code")
  if (full?.type !== "code") return
  assert.equal(full.code.split("\n").length, 30, "not stopped at the preview")
  assert.equal(full.start, 1)
  assert.deepEqual(full.mark, [12, 13])
  const card = s.visual
  assert.ok(card?.type === "code" && card.code.split("\n").length <= 6, "the card keeps a short preview")
})

test("a Files Markdown record, cut short: the text without the note", () => {
  assert.deepEqual(recordText("# Plan\n\nThe plan.\n\n…(the rest is in Files)"), {
    text: "# Plan\n\nThe plan.",
    truncated: true,
  })
  assert.equal(recordText("**Cited: line 3**\n\n```\n▌ 3  x\n```\n\n[Open the whole file](https://e.x)"), undefined)
  assert.equal(recordText("![a.png](/t.png)\n\n[Full size](/a.png)"), undefined)
  assert.deepEqual(recordText("````md\nhas ``` inside\n````"), { text: "has ``` inside", lang: "md", truncated: false })
})
