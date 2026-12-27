import assert from "node:assert/strict"
import { test } from "node:test"
import {
  composerRefs,
  keysAt,
  pastedSpan,
  plainReferencesFor,
  rememberPlainReferences,
  shiftSpans,
} from "./composer-core.ts"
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

test("what a turn keeps as text is its own: the same text sent three times, undone only the second time", () => {
  const text = "https://example.test/orchard"
  const [ref] = composerRefs(text, find)
  const key = ref?.key as string
  // First send: nothing kept as text. Drawn before the second is sent.
  rememberPlainReferences(text, [])
  assert.equal(plainReferencesFor("t1", text), undefined)
  // Second send: kept as text.
  rememberPlainReferences(text, [key])
  assert.ok(plainReferencesFor("t2", text)?.has(key))
  // Third send: nothing kept as text; the second's choice is not the third's.
  rememberPlainReferences(text, [])
  assert.equal(plainReferencesFor("t3", text), undefined)
  // Drawn again, each turn keeps what it took.
  assert.equal(plainReferencesFor("t1", text), undefined)
  assert.ok(plainReferencesFor("t2", text)?.has(key))
  assert.equal(plainReferencesFor("t3", text), undefined)
})

test("a turn takes its choices as sent or as shown trimmed; a withdrawn send leaves none", () => {
  const text = "  CW-20990101-0009 and https://example.com/x  "
  const [first] = composerRefs(text, find)
  const key = first?.key as string
  rememberPlainReferences(text.trim(), [key])
  assert.ok(plainReferencesFor("u1", text)?.has(key), "the displayed turn may be the untrimmed text")
  assert.equal(plainReferencesFor("u2", text), undefined, "taken once")
  const gone = rememberPlainReferences("withdrawn https://example.com/w", [key])
  gone.withdraw()
  assert.equal(plainReferencesFor("u3", "withdrawn https://example.com/w"), undefined)
  // A turn drawn before its text came takes nothing yet, and can take it once it has come.
  rememberPlainReferences("late https://example.com/l", [key])
  assert.equal(plainReferencesFor("u4", ""), undefined)
  assert.ok(plainReferencesFor("u4", "late https://example.com/l")?.has(key))
})

test("kept-as-text spans move with edits before them and go with edits that touch them", () => {
  const prev = "a https://example.com/x b"
  const span = { start: 2, end: 23 }
  assert.deepEqual(shiftSpans(prev, `zz${prev}`, [span]), [{ start: 4, end: 25 }])
  assert.deepEqual(shiftSpans(prev, `${prev} more`, [span]), [span])
  assert.deepEqual(
    shiftSpans(prev, prev.replace("example", "exaample"), [span]),
    [],
    "typed into it: no longer that reference",
  )
})

test("pasting the same reference just before it: the hint says which is new", () => {
  const url = "https://example.test/orchard "
  const prev = url
  const next = url + url
  const plain = [{ start: 0, end: url.length - 1 }]
  // The text alone would say the second copy is the new one.
  assert.deepEqual(shiftSpans(prev, next, plain), plain)
  // The paste at 0 says the first is new: the kept one moved on.
  const edit = { start: 0, end: 0, text: url }
  assert.deepEqual(shiftSpans(prev, next, plain, edit), [{ start: url.length, end: 2 * url.length - 1 }])
  assert.deepEqual(pastedSpan(prev, next, edit), { start: 0, end: url.length })
  // A hint that is not what happened is not used.
  assert.deepEqual(shiftSpans(prev, `${prev}x`, plain, edit), plain)
  assert.equal(pastedSpan(prev, `${prev}x`, edit), undefined)
  // CRLF pasted lands as LF.
  assert.deepEqual(pastedSpan("", "a\nb", { start: 0, end: 0, text: "a\r\nb" }), { start: 0, end: 3 })
})

test("the keys sent are those of the spans, in the text sent (the draft trimmed, maybe more after)", () => {
  const draft = "  https://example.com/a and https://example.com/a  "
  const sent = `${draft.trim()}\n\nCW-20990101-0009`
  const refs = composerRefs(sent, find)
  const second = { start: draft.lastIndexOf("https"), end: draft.lastIndexOf("https") + "https://example.com/a".length }
  assert.deepEqual(keysAt(draft, sent, [second], refs), [refs[1]?.key])
  assert.deepEqual(keysAt(draft, "something else", [second], composerRefs("something else", find)), [])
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
