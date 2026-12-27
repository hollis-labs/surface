import assert from "node:assert/strict"
import { test } from "node:test"
import { fenceOf, highlightLocally, highlightRemote, MAX_REMOTE_CHARS, setCodeHighlighter } from "./highlight.ts"

test("highlight.js in the page: role-tagged tokens by line, never HTML", () => {
  const lines = highlightLocally('const a = "x" // note\nreturn 1', "ts")
  assert.equal(lines.length, 2)
  const roles = lines.flat().map((t) => `${t.role ?? "plain"}:${t.text}`)
  assert.ok(roles.includes("keyword:const"), roles.join(" "))
  assert.ok(roles.includes('string:"x"'), roles.join(" "))
  assert.ok(roles.includes("comment:// note"), roles.join(" "))
  assert.ok(roles.includes("number:1"), roles.join(" "))
  assert.equal(
    lines
      .flat()
      .map((t) => t.text)
      .join(""),
    'const a = "x" // notereturn 1',
  )
  // An unknown language is plain text, not an error.
  assert.deepEqual(highlightLocally("a\n\nb", "brainfuck"), [[{ text: "a" }], [], [{ text: "b" }]])
})

test("the app's highlighter: blocks asked in one tick go in one batch, answers are cached by content", async () => {
  const batches: string[][] = []
  const remove = setCodeHighlighter(async (blocks) => {
    batches.push(blocks.map((b) => `${b.lang}:${b.code}`))
    return blocks.map((b) => [[{ text: b.code, role: "keyword" as const }]])
  })
  try {
    const [a, b] = await Promise.all([highlightRemote("x", "ts"), highlightRemote("y", "go")])
    assert.deepEqual(batches, [["ts:x", "go:y"]])
    assert.deepEqual(a, [[{ text: "x", role: "keyword" }]])
    assert.deepEqual(b, [[{ text: "y", role: "keyword" }]])
    await highlightRemote("x", "ts")
    assert.equal(batches.length, 1, "a cached answer asks nothing")
  } finally {
    remove()
  }
})

test("falls back when the highlighter fails, has no answer, or the block is too long; a failure is not cached", async () => {
  let calls = 0
  let fail = true
  const remove = setCodeHighlighter(async (blocks) => {
    calls++
    if (fail) throw new Error("service down")
    return blocks.map(() => null)
  })
  try {
    assert.equal(await highlightRemote("z", "ts"), null)
    fail = false
    assert.equal(await highlightRemote("z", "ts"), null, "asked again after a failure; no answer is null")
    assert.equal(calls, 2)
    assert.equal(await highlightRemote("x".repeat(MAX_REMOTE_CHARS + 1), "ts"), null)
    assert.equal(calls, 2, "too long: not sent")
  } finally {
    remove()
  }
  assert.equal(await highlightRemote("z", "ts"), null, "no highlighter: null")
})

test("a Markdown fence's language and text from its hast element", () => {
  const pre = {
    type: "element",
    tagName: "pre",
    children: [
      {
        type: "element",
        tagName: "code",
        properties: { className: ["hljs", "language-ts"] },
        children: [
          {
            type: "element",
            tagName: "span",
            properties: { className: ["hljs-keyword"] },
            children: [{ type: "text", value: "const" }],
          },
          { type: "text", value: " a = 1\n" },
        ],
      },
    ],
  }
  assert.deepEqual(fenceOf(pre), { lang: "ts", code: "const a = 1" })
  assert.equal(fenceOf({ type: "element", tagName: "pre", children: [] }), undefined)
})
