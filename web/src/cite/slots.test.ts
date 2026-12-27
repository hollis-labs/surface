import assert from "node:assert/strict"
import { test } from "node:test"
import type { RefEntity } from "./core/index.ts"
import { contentSlots, contentURL } from "./slots.ts"

const HTML = ["<!doctype html>", "<html><body><h1>Review</h1><script>alert(1)</script></body></html>"]
const text = (lines: string[], start = 1, mark?: number): RefEntity["preview"] => ({
  kind: "text",
  lines,
  start,
  ...(mark ? { markStart: mark, markEnd: mark } : {}),
})

test("an HTML artifact previews as the rendered page, never its raw HTML (mark mk_b71c32adcab2)", () => {
  const ref = { kind: "artifact", canonical: "artifact:project/ops/2026-12-26-review/v2/index.html" }
  const withURL = contentSlots(ref, {
    title: "Review",
    url: "https://artifacts.example/a/project/ops/2026-12-26-review/v2/index.html",
    preview: text(HTML),
  })
  assert.equal(withURL.content, "html")
  assert.deepEqual(withURL.visual, {
    type: "page",
    title: "Review",
    src: "https://artifacts.example/a/project/ops/2026-12-26-review/v2/index.html",
  })
  assert.deepEqual(
    withURL.tabs?.map((t) => t.title),
    ["Page", "Source"],
  )
  assert.equal(withURL.tabs?.[1]?.visual?.type, "code")
  assert.equal(withURL.url, "https://artifacts.example/a/project/ops/2026-12-26-review/v2/index.html")
  // A local file's download route draws it but is not offered as its link.
  const media = contentSlots(
    { kind: "path", canonical: "shots/a.mp4" },
    { title: "a.mp4", download: "/api/m/files/raw?path=a.mp4&download=1" },
  )
  assert.deepEqual(media.visual, { type: "video", src: "/api/m/files/raw?path=a.mp4", title: "a.mp4" })
  assert.equal(media.url, undefined)
  // A local HTML file has no address: the page is drawn from its text, still in the sandbox.
  const local = contentSlots(
    { kind: "path", canonical: "site/index.html" },
    { title: "index.html", preview: text(HTML) },
  )
  assert.equal(local.visual?.type, "page")
  assert.equal(local.visual?.type === "page" && local.visual.srcDoc, HTML.join("\n"))
})

test("Markdown renders, with Document and Source tabs", () => {
  const s = contentSlots(
    { kind: "path", canonical: "docs/launch-api.md" },
    { title: "launch-api.md", preview: text(["# Launch", "", "text"]) },
  )
  assert.equal(s.visual?.type, "markdown")
  assert.deepEqual(
    s.tabs?.map((t) => t.title),
    ["Document", "Source"],
  )
})

test("code is highlighted by language with the cited line marked", () => {
  const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 10}`)
  const s = contentSlots(
    { kind: "path", canonical: "web/src/cite/preview-code.ts:14" },
    { title: "preview-code.ts", preview: text(lines, 10, 14) },
  )
  assert.equal(s.content, "code")
  const v = s.visual
  assert.ok(v?.type === "code")
  if (v?.type !== "code") return
  assert.equal(v.lang, "typescript")
  assert.deepEqual(v.mark, [14, 14])
  // The preview starts just before the cited line and holds a few lines.
  assert.equal(v.start, 13)
  assert.equal(v.code.split("\n").length, 6)
  assert.equal(s.tabs?.[0]?.title, "Code")
})

test("JSON is pretty and highlighted, with a Fields tab when it is a document", () => {
  const s = contentSlots(
    { kind: "path", canonical: "boot/agent.json" },
    { title: "agent.json", preview: text(['{"id":"homebrew","max_sessions":10}']) },
  )
  assert.equal(s.visual?.type, "json")
  assert.deepEqual(
    s.tabs?.map((t) => t.title),
    ["Fields", "JSON"],
  )
})

test("images, video and audio show themselves", () => {
  const img = contentSlots({ kind: "url", canonical: "https://example.com/a.png" }, undefined)
  assert.deepEqual(img.visual, { type: "image", src: "https://example.com/a.png", alt: "https://example.com/a.png" })
  const vid = contentSlots({ kind: "url", canonical: "https://example.com/a.webm" }, undefined)
  assert.equal(vid.visual?.type, "video")
  assert.equal(vid.tabs?.[0]?.title, "Player")
  const aud = contentSlots(
    { kind: "artifact", canonical: "artifact:project/x/2026-01-01-y/v1/recap.m4a" },
    { title: "recap.m4a", url: "https://artifacts.example/a/project/x/2026-01-01-y/v1/recap.m4a" },
  )
  assert.deepEqual(aud.visual, {
    type: "audio",
    src: "https://artifacts.example/a/project/x/2026-01-01-y/v1/recap.m4a",
    title: "recap.m4a",
  })
})

test("a web address is a web card that opens where it lives", () => {
  const s = contentSlots({ kind: "url", canonical: "https://shiki.style/guide/transformers" }, undefined)
  assert.deepEqual(s.visual, { type: "web", url: "https://shiki.style/guide/transformers" })
  assert.equal(s.url, "https://shiki.style/guide/transformers")
  assert.equal(s.tabs, undefined)
})

test("the content's address: the URL itself, the file, or its bytes without the download flag", () => {
  assert.equal(contentURL({ kind: "url", canonical: "https://e.x/a" }), "https://e.x/a")
  assert.equal(
    contentURL({ kind: "path", canonical: "a.png" }, { title: "a", download: "/api/files/raw?p=a.png&download=1" }),
    "/api/files/raw?p=a.png",
  )
  assert.equal(contentURL({ kind: "path", canonical: "a" }, { title: "a" }), undefined)
})

test("cited lines of a Markdown or JSON file show the source with those lines marked", () => {
  const lines = Array.from({ length: 10 }, (_, i) => `line ${i + 18}`)
  const s = contentSlots(
    { kind: "path", canonical: "~/work/long.md:20-24" },
    { title: "long.md", preview: { kind: "text", lines, start: 18, markStart: 20, markEnd: 24 } },
  )
  assert.equal(s.content, "code")
  assert.ok(s.visual?.type === "code" && s.visual.lang === "markdown")
  assert.deepEqual(s.visual?.type === "code" && s.visual.mark, [20, 24])
})
