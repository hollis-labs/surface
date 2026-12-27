import assert from "node:assert/strict"
import { test } from "node:test"
import { composerRefs, plainReferences, rememberPlainReferences } from "./composer-core.ts"
import { createDefaultRefRegistry, detect } from "./core/index.ts"

const registry = createDefaultRefRegistry({})
const find = (t: string) => detect(t, registry)

test("references in a composer's text, with keys that count repeats", () => {
  const text = "See https://example.com/a and web/src/a.ts:12, then https://example.com/a again."
  const refs = composerRefs(text, find)
  assert.deepEqual(
    refs.map((r) => [r.kind, r.raw, text.slice(r.start, r.end)]),
    [
      ["url", "https://example.com/a", "https://example.com/a"],
      ["path.relative", "web/src/a.ts:12", "web/src/a.ts:12"],
      ["url", "https://example.com/a", "https://example.com/a"],
    ],
  )
  assert.notEqual(refs[0]?.key, refs[2]?.key, "the second of the same is its own chip")
  assert.equal(refs[1]?.family, "file")
  // Keys do not depend on where in the text: typing before a reference keeps its key.
  const shifted = composerRefs(`Hello. ${text}`, find)
  assert.deepEqual(
    shifted.map((r) => r.key),
    refs.map((r) => r.key),
  )
})

test("a sent text remembers which references were kept as plain text, as sent or as shown", () => {
  const text = "  CW-20990101-0009 and https://example.com/x  "
  const [first] = composerRefs(text, find)
  rememberPlainReferences(text.trim(), [first?.key as string])
  assert.ok(plainReferences(text.trim())?.has(first?.key as string))
  assert.ok(plainReferences(text)?.has(first?.key as string), "the displayed turn may be the untrimmed text")
  assert.equal(plainReferences("other"), undefined)
  rememberPlainReferences("nothing", [])
  assert.equal(plainReferences("nothing"), undefined)
})

test("detection never alters the text: the slices of the references and the gaps give it back", () => {
  for (const text of [
    "  leading and trailing  ",
    "é decomposed é and https://example.com/café あい",
    "line one\n\n  https://example.com/a\ttab\r\nCRLF web/src/a.ts:3",
  ]) {
    const refs = composerRefs(text, find)
    let at = 0
    let rebuilt = ""
    for (const r of refs) {
      rebuilt += text.slice(at, r.start) + r.raw
      at = r.end
    }
    rebuilt += text.slice(at)
    assert.equal(rebuilt, text)
  }
})
