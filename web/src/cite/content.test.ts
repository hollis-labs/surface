import assert from "node:assert/strict"
import { test } from "node:test"
import { contentTypeOf, extOf, isMedia, languageOf, prettyJSON } from "./content.ts"

const ref = (kind: string, canonical: string) => ({ kind, canonical })

test("extensions, through URLs, anchors and line numbers", () => {
  assert.equal(extOf("https://a.example/x/index.html?v=2#top"), "html")
  assert.equal(extOf("web/src/cite/preview-code.ts:12"), "ts")
  assert.equal(extOf("web/src/cite/preview-code.ts:12-20"), "ts")
  assert.equal(extOf("docs/Makefile"), "makefile")
  assert.equal(extOf("README"), "")
  assert.equal(extOf(".env"), "")
})

test("each content type, by kind and name", () => {
  const cases: Array<[string, string, string]> = [
    ["artifact", "artifact:project/ops/2026-12-26-review/v2/index.html", "html"],
    ["artifact", "artifact:project/ops/2026-12-26-review/v2", "html"],
    ["artifact.preview", "tachyon-cite", "html"],
    ["path", "tether/docs/launch-api.md", "markdown"],
    ["path", "web/src/cite/preview-code.ts:12", "code"],
    ["path", "boot/homebrew/agent.json", "json"],
    ["url", "https://example.com/shots/stage.PNG", "image"],
    ["url", "https://example.com/demo.mp4", "video"],
    ["path", "~/Music/session-recap.m4a", "audio"],
    ["url", "https://shiki.style/guide/transformers", "web"],
    ["url", "https://example.com/main.go", "web"],
    ["torque.task", "CW-20261227-0024", "record"],
    ["forge.pr", "github:hollis-labs/surface#41", "record"],
    ["tesseract.item", "01M7T1BJ53BCQWTPC844XEEN4Q", "record"],
  ]
  for (const [kind, canonical, want] of cases)
    assert.equal(contentTypeOf(ref(kind, canonical)), want, `${kind} ${canonical}`)
})

test("an image preview is an image, a folder is a record", () => {
  assert.equal(
    contentTypeOf(ref("path", "shots/a"), { title: "a", preview: { kind: "image", image: "/t.png" } }),
    "image",
  )
  assert.equal(
    contentTypeOf(ref("artifact", "artifact:project/x/2026-01-01-y/v1"), {
      title: "y",
      subtitle: "Folder in shared storage",
    }),
    "record",
  )
  assert.equal(
    contentTypeOf(ref("path", "notes/todo"), { title: "todo", preview: { kind: "text", lines: ["a"] } }),
    "code",
  )
})

test("languages and media", () => {
  assert.equal(languageOf("a/b.tsx"), "typescript")
  assert.equal(languageOf("x.go"), "go")
  assert.equal(languageOf("x.png"), undefined)
  assert.ok(isMedia("audio") && isMedia("image") && !isMedia("html"))
})

test("JSON is pretty-printed; JSON Lines line by line; anything else is not JSON", () => {
  assert.equal(prettyJSON('{"a":1}'), '{\n  "a": 1\n}')
  assert.equal(prettyJSON('{"a":1}\n{"b":2}'), '{"a":1}\n{"b":2}')
  assert.equal(prettyJSON("not json"), undefined)
})
