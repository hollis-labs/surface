// Templates against the records the server really sends. record-shapes.json was written by
// Surface's own module.Resolved.Entity(…, full) (module/artifacts.go, v0.38.0) for synthetic
// artifacts; the Files shapes below follow the files module's citeBody, citedBlock and fence.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import type { RefEntity } from "./core/index.ts"
import {
  citedBlock,
  contentSlots,
  isFileContent,
  recordInfo,
  recordText,
  resolveAgainst,
  sizeAtLeast,
} from "./slots.ts"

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
  assert.deepEqual(recordText(e.body, recordInfo(art("artifact-go-truncated"), e, e)), {
    text: "package main\n\nfunc main() {}",
    lang: "go",
    truncated: true,
  })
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

test("the cited block is the Files module's exactly: rebuilt from the preview, byte for byte", () => {
  const preview = { kind: "text" as const, lines: lines.slice(10, 14), start: 11, markStart: 12, markEnd: 13 }
  assert.equal(citedBlock(preview), citedBody.slice(0, citedBody.indexOf("\n\n**The file**")))
})

const filesInfo = (name: string, preview?: RefEntity["preview"]) => ({ names: [name], preview })

test("a Files Markdown record, cut short: the text without the note; no text when only cited lines or an image", () => {
  assert.deepEqual(
    recordText("# Plan\n\nThe plan.\n\n…(the rest is in Files)", {
      ...filesInfo("notes/plan.md"),
      producer: "files",
      size: 300000,
    }),
    {
      text: "# Plan\n\nThe plan.",
      lang: "markdown",
      truncated: true,
    },
  )
  const p = { kind: "text" as const, lines: ["x"], start: 3, markStart: 3 }
  assert.equal(recordText(`${citedBlock(p)}\n\n[Open the whole file](https://e.x)`, filesInfo("a.ts", p)), undefined)
  assert.equal(
    recordText("![a.png](/t.png)\n\n[Full size](/a.png)", filesInfo("a.png", { kind: "image", image: "/t.png" })),
    undefined,
  )
  assert.deepEqual(recordText('````ts\nconst s = "```"\n````', filesInfo("a.ts")), {
    text: 'const s = "```"',
    lang: "ts",
    truncated: false,
  })
})

// The review's repros, from module.Resolved.Entity: a Markdown file is its own source.
test("a Markdown artifact with a literal **Files** paragraph keeps all of it", () => {
  const e = shapes["artifact-md-files-paragraph"] as RefEntity
  const ref = art("artifact-md-files-paragraph")
  const whole = "# Release\n\n**Files**\n\nThe archive holds two files."
  assert.equal(e.body, whole)
  assert.deepEqual(recordText(e.body, recordInfo(ref, e, e)), { text: whole, lang: "markdown", truncated: false })
  const s = contentSlots(ref, e, e)
  const doc = s.tabs?.find((t) => t.id === "document")?.visual
  const src = s.tabs?.find((t) => t.id === "source")?.visual
  assert.ok(doc?.type === "markdown" && doc.text === whole)
  assert.ok(src?.type === "code" && src.code === whole)
})

test("a Markdown artifact that is one fenced example keeps its fences in Document and Source", () => {
  const e = shapes["artifact-md-one-fence"] as RefEntity
  const ref = art("artifact-md-one-fence")
  const whole = '```python\nprint("hello")\n```'
  assert.equal(e.body, whole)
  const s = contentSlots(ref, e, e)
  assert.equal(s.content, "markdown")
  const doc = s.tabs?.find((t) => t.id === "document")?.visual
  const src = s.tabs?.find((t) => t.id === "source")?.visual
  assert.ok(doc?.type === "markdown" && doc.text === whole, "rendered as Markdown with its fenced block")
  assert.ok(src?.type === "code" && src.code === whole && src.lang === "markdown")
})

test("a truncated Markdown artifact: its preview lines, without the note", () => {
  const e = shapes["artifact-md-truncated"] as RefEntity
  const ref = art("artifact-md-truncated")
  assert.deepEqual(recordText(e.body, recordInfo(ref, e, e)), {
    text: "# Long\n\nFirst part.",
    lang: "markdown",
    truncated: true,
  })
})

// Review round 3, from module.Resolved.Entity: an artifact's source is its preview lines.
const docAndSource = (name: string) => {
  const e = shapes[name] as RefEntity
  const s = contentSlots(art(name), e, e)
  const doc = s.tabs?.find((t) => t.id === "document")?.visual
  const src = s.tabs?.find((t) => t.id === "source")?.visual
  return {
    doc: doc?.type === "markdown" ? doc.text : undefined,
    src: src?.type === "code" ? src.code : undefined,
    body: e.body,
  }
}

test("a Markdown artifact with sibling files: only its own lines, no Files list (complete or truncated)", () => {
  for (const name of ["artifact-md-siblings", "artifact-md-siblings-truncated"]) {
    const { doc, src, body } = docAndSource(name)
    assert.match(body ?? "", /\*\*Files\*\*/, "the producer appended the list")
    assert.equal(doc, "# Siblings\n\nOnly these three lines.", name)
    assert.equal(src, "# Siblings\n\nOnly these three lines.", name)
  }
})

test("a complete Markdown artifact whose last paragraph reads like a producer note keeps it", () => {
  const files = docAndSource("artifact-md-files-note-text")
  assert.equal(files.doc, "# Notes\n\nBody.\n\n…(the rest is in Files)")
  assert.equal(files.src, files.doc)
  const own = docAndSource("artifact-md-artifact-note-text")
  assert.ok(own.doc?.endsWith("[open it](https://artifacts.example.com/a/project/x/2026-01-01-docs/v1/own-note.md)."))
  assert.equal(own.src, own.doc)
})

test("a Files Markdown record: the note comes off only when the file is larger than the text", () => {
  const body = "# Plan\n\nThe plan.\n\n…(the rest is in Files)"
  const info = (size: string) => ({ names: ["notes/plan.md"], producer: "files" as const, size: sizeAtLeast(size) })
  assert.deepEqual(recordText(body, info("300.0 KB")), {
    text: "# Plan\n\nThe plan.",
    lang: "markdown",
    truncated: true,
  })
  // The whole file is what is shown, its last paragraph those words: kept.
  assert.deepEqual(recordText(body, info(`${new TextEncoder().encode(body).length} B`)), {
    text: body,
    lang: "markdown",
    truncated: false,
  })
  assert.equal(recordText(body, { names: ["notes/plan.md"], producer: "files" })?.text, body, "no size: kept")
  assert.equal(sizeAtLeast("1.5 KB"), Math.floor(1.45 * 1024))
  assert.equal(sizeAtLeast("470 B"), 470)
  assert.equal(sizeAtLeast("big"), undefined)
})
