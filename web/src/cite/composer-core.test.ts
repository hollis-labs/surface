import assert from "node:assert/strict"
import { describe, it, test } from "node:test"
import {
  composerRefs,
  keepPlainReferences,
  keysAt,
  pastedSpan,
  plainReferencesFor,
  shiftSpans,
  shownRefs,
} from "./composer-core.ts"
import { createDefaultRefRegistry, detect } from "./core/index.ts"
import { citeSegments } from "./remark.ts"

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

test("what a turn keeps as text is bound to the turn, never to its text", () => {
  const text = "https://example.test/orchard"
  const [ref] = composerRefs(text, find)
  const key = ref?.key as string
  // Two identical messages sent from a queue; only the second kept as text. Its turn is bound as
  // it is sent, whichever turn is drawn first.
  keepPlainReferences("user:second", [key])
  assert.equal(plainReferencesFor("user:first"), undefined)
  assert.ok(plainReferencesFor("user:second")?.has(key))
  // Nothing kept: nothing bound.
  keepPlainReferences("user:third", [])
  assert.equal(plainReferencesFor("user:third"), undefined)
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

test("a queued message put back before a draft that repeats it: the draft's kept one moves past it", () => {
  const url = "https://example.test/orchard"
  const queued = url
  const prev = url
  const next = `${queued}\n\n${prev}`
  const kept = [{ start: 0, end: url.length }]
  // The text alone puts the change at the end and leaves the kept span on the first URL.
  assert.deepEqual(shiftSpans(prev, next, kept), kept)
  // The edit (the queued text and a blank line put in at 0) moves it to the draft's own URL.
  assert.deepEqual(shiftSpans(prev, next, kept, { start: 0, end: 0, text: `${queued}\n\n` }), [
    { start: url.length + 2, end: 2 * url.length + 2 },
  ])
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

describe("a draft's references are a sent message's (citeSegments)", () => {
  const registry = createDefaultRefRegistry()
  registry.register({
    id: "tesseract.item",
    label: "Tesseract item",
    priority: 70,
    scan: (text) =>
      [...text.matchAll(/(?:tesseract:)?([0-7][0-9A-HJKMNP-TV-Z]{25})/g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        canonical: m[1],
      })),
  })
  registry.register({
    id: "torque.task",
    label: "Torque task",
    priority: 70,
    scan: (text) =>
      [...text.matchAll(/CW-\d{8}-\d{4}/g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        canonical: m[0],
      })),
  })
  const refs = (text: string) => composerRefs(text, (t) => citeSegments(t, registry))
  it("a bare ULID, in prose or code, waits for its record; a prefixed one does not", () => {
    const got = refs(
      "See 07ZZZZZZZZZZZZZZZZZZZZZZZ1, `07ZZZZZZZZZZZZZZZZZZZZZZZ2` and tesseract:07ZZZZZZZZZZZZZZZZZZZZZZZ3.",
    )
    assert.deepEqual(
      got.map((r) => [r.raw, r.verify ?? false]),
      [
        ["07ZZZZZZZZZZZZZZZZZZZZZZZ1", true],
        ["`07ZZZZZZZZZZZZZZZZZZZZZZZ2`", true],
        ["tesseract:07ZZZZZZZZZZZZZZZZZZZZZZZ3", false],
      ],
    )
  })
  it("a code span that is wholly one id is that reference, backticks and all", () => {
    const [r] = refs("Do `CW-19990101-0001` next; `npm test` stays code.")
    assert.equal(refs("Do `CW-19990101-0001` next; `npm test` stays code.").length, 1)
    assert.deepEqual(
      [r.kind, r.canonical, r.raw, r.verify],
      ["torque.task", "CW-19990101-0001", "`CW-19990101-0001`", undefined],
    )
  })
})

describe("the chips a draft shows follow the text", () => {
  const registry = createDefaultRefRegistry()
  registry.register({
    id: "tesseract.item",
    label: "Tesseract item",
    priority: 70,
    scan: (text) =>
      [...text.matchAll(/[0-7][0-9A-HJKMNP-TV-Z]{25}/g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        canonical: m[0],
      })),
  })
  const ULID = "07ZZZZZZZZZZZZZZZZZZZZZZZ1"
  const chips = (text: string, resolved: string[]) => {
    const refs = composerRefs(text, (t) => citeSegments(t, registry))
    return shownRefs(refs, new Set(refs.filter((r) => resolved.includes(r.canonical)).map((r) => r.key))).map((r) => [
      r.start,
      text.slice(r.start, r.end),
    ])
  }
  it("a resolved ULID keeps its place as text is typed before, inside and after it", () => {
    assert.deepEqual(chips(`Read ${ULID} today`, [ULID]), [[5, ULID]])
    assert.deepEqual(chips(`See Read ${ULID} today`, [ULID]), [[9, ULID]], "before")
    assert.deepEqual(
      chips(`See Read ${ULID.slice(0, 10)}-${ULID.slice(10)} today`, [ULID]),
      [],
      "inside: no longer that id",
    )
    assert.deepEqual(chips(`See Read ${ULID} today, now`, [ULID]), [[9, ULID]], "after")
  })
  it("one that has not resolved is not a chip", () => {
    assert.deepEqual(chips(`Read ${ULID} today`, []), [])
  })
})
