import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { codeCandidateChip, codeCandidateView, OPAQUE_CODE_ID } from "./code-candidate.ts"
import { citeCopyText } from "./copy.ts"
import { createDefaultRefRegistry, createRefResolverClient, type KindResolver, type RefState } from "./core/index.ts"
import { citeSegmentLabel, citeSegments, citeTransform } from "./remark.ts"

const entity = { title: "Cite design" }

describe("a bare ULID in code is a chip only once it resolves", () => {
  it("a resolving ULID becomes a chip", () => {
    assert.equal(codeCandidateView(true, { status: "found", entity, fetchedAt: 1 }), "chip")
  })
  it("a ULID that does not resolve stays code", () => {
    assert.equal(codeCandidateView(true, { status: "not-found", fetchedAt: 1 }), "code")
    assert.equal(
      codeCandidateView(true, { status: "unavailable", entity, reason: "unsupported", fetchedAt: 1 }),
      "code",
    )
  })
  it("a resolver error stays code, stale preview or not", () => {
    assert.equal(codeCandidateView(true, { status: "error", message: "down", fetchedAt: 1 }), "code")
    assert.equal(codeCandidateView(true, { status: "error", message: "down", fetchedAt: 1, stale: entity }), "code")
  })
  it("stays code with no resolver, and while it is being looked up", () => {
    const states: RefState[] = [{ status: "idle" }, { status: "loading" }, { status: "unsupported" }]
    for (const s of states) assert.equal(codeCandidateView(true, s), "code")
    assert.equal(codeCandidateView(false, { status: "found", entity, fetchedAt: 1 }), "code")
  })
  it("found: the chip shows and copies the span's text, byte for byte", () => {
    const span = "07ZZZZZZZZZZZZZZZZZZZZZZZ1"
    const chip = codeCandidateChip(span)
    assert.equal(chip.label, span, "what is seen")
    assert.equal(citeCopyText(chip.raw, chip.label), span, "what a copy gives")
  })
  it("is only a bare ULID", () => {
    assert.ok(OPAQUE_CODE_ID.test("07ZZZZZZZZZZZZZZZZZZZZZZZ1"))
    for (const v of ["tesseract:07ZZZZZZZZZZZZZZZZZZZZZZZ1", "87ZZZZZZZZZZZZZZZZZZZZZZZ1", "CW-20990101-0018"])
      assert.ok(!OPAQUE_CODE_ID.test(v), v)
  })
})

describe("through the resolver client, as the page asks", () => {
  const KIND = "tesseract.item"
  const RECORD = "07ZZZZZZZZZZZZZZZZZZZZZZZ1"
  // A ULID-shaped run id: no record has it.
  const RUN = "01JRVNAAAABBBBCCCCDDDDEEEE"
  const tick = () => new Promise((r) => setTimeout(r, 5))
  /** What the candidate shows once the client has its answer for the id. */
  async function shown(resolver: KindResolver, id: string) {
    const c = createRefResolverClient({ resolvers: { [KIND]: resolver }, batchWindowMs: 1 })
    c.request([{ kind: KIND, canonical: id }])
    await tick()
    const view = codeCandidateView(true, c.get(KIND, id))
    c.dispose()
    return view
  }
  const records: KindResolver = {
    resolveMany: async (ids) =>
      Object.fromEntries(
        ids.map((id) => [id, id === RECORD ? { status: "found", entity } : { status: "not-found" }] as const),
      ),
  }
  it("found: a chip", async () => assert.equal(await shown(records, RECORD), "chip"))
  it("not found: code", async () => assert.equal(await shown(records, "07ZZZZZZZZZZZZZZZZZZZZZZZ2"), "code"))
  it("a run or turn id the size of a ULID: not found, so code", async () => {
    assert.ok(OPAQUE_CODE_ID.test(RUN), "the run id is ULID-shaped")
    assert.equal(await shown(records, RUN), "code")
  })
  it("the service unavailable (503): code", async () => {
    const down: KindResolver = {
      resolveMany: async () => {
        // What the page's call() throws for a response that is not ok.
        throw Object.assign(new Error("Service Unavailable"), { status: 503 })
      },
    }
    assert.equal(await shown(down, RECORD), "code")
  })
})

describe("remarkCite marks the candidate and keeps its code", () => {
  // A stand-in for the Tesseract item kind: what matters here is the span's shape.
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
  const transform = (value: string) => {
    const tree = { type: "root", children: [{ type: "paragraph", children: [{ type: "inlineCode", value }] }] }
    citeTransform(registry, tree)
    return tree.children[0].children[0] as {
      type: string
      data?: { hProperties?: Record<string, string> }
      children?: { type: string; value?: string }[]
    }
  }
  it("a bare ULID: a cite to verify, its content the inline code as written", () => {
    const n = transform("07ZZZZZZZZZZZZZZZZZZZZZZZ1")
    assert.equal(n.type, "cite")
    assert.equal(n.data?.hProperties?.dataCiteVerify, "found")
    assert.equal(n.data?.hProperties?.dataCiteId, "07ZZZZZZZZZZZZZZZZZZZZZZZ1")
    assert.deepEqual(n.children, [{ type: "inlineCode", value: "07ZZZZZZZZZZZZZZZZZZZZZZZ1" }])
  })
  it("run and turn ids in code are code", () => {
    for (const v of ["run_0123456789abcdef0123456789abcdef", "turn_0123456789abcdef01234567", "queued.mz0aaaa1bbbb2c"])
      assert.deepEqual(transform(v), { type: "inlineCode", value: v }, v)
  })
  it("a prefixed id needs no lookup", () => {
    const n = transform("tesseract:07ZZZZZZZZZZZZZZZZZZZZZZZ1")
    assert.equal(n.type, "cite")
    assert.equal(n.data?.hProperties?.dataCiteVerify, undefined)
  })
})

describe("a bare ULID in prose is a chip only once it resolves, as in code", () => {
  const registry = createDefaultRefRegistry()
  registry.register({
    id: "tesseract.item",
    label: "Tesseract item",
    priority: 70,
    scan: (text) =>
      [...text.matchAll(/(?:tesseract(?:\.item)?:)?([0-7][0-9A-HJKMNP-TV-Z]{25})/g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        canonical: m[1],
      })),
  })
  type Node = { type: string; value?: string; data?: { hProperties?: Record<string, string> }; children?: Node[] }
  /** What remarkCite makes of a paragraph of prose. */
  const prose = (value: string) => {
    const tree = { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value }] }] }
    citeTransform(registry, tree)
    return tree.children[0].children as Node[]
  }
  const RECORD = "07ZZZZZZZZZZZZZZZZZZZZZZZ1"
  const MISSING = "07ZZZZZZZZZZZZZZZZZZZZZZZ2"

  it("a bare ULID: a cite to verify, its content the text as written", () => {
    const [before, n, after] = prose(`Item ${RECORD} holds it.`)
    assert.deepEqual(before, { type: "text", value: "Item " })
    assert.equal(n.type, "cite")
    assert.equal(n.data?.hProperties?.dataCiteVerify, "found")
    assert.equal(n.data?.hProperties?.dataCiteId, RECORD)
    assert.deepEqual(n.children, [{ type: "text", value: RECORD }], "shown and copied as written until found")
    assert.deepEqual(after, { type: "text", value: " holds it." })
  })
  it("prefixed forms are chips without a lookup", () => {
    for (const written of [`tesseract:${RECORD}`, `tesseract.item:${RECORD}`]) {
      const n = prose(`See ${written}.`)[1]
      assert.equal(n.type, "cite", written)
      assert.equal(n.data?.hProperties?.dataCiteVerify, undefined, written)
      assert.deepEqual(n.children, [{ type: "text", value: written }], written)
    }
  })
  it("through the resolver client: the one that resolves is a chip, the one that does not stays text", async () => {
    const resolver: KindResolver = {
      resolveMany: async (ids) =>
        Object.fromEntries(
          ids.map((id) => [id, id === RECORD ? { status: "found", entity } : { status: "not-found" }] as const),
        ),
    }
    const c = createRefResolverClient({ resolvers: { "tesseract.item": resolver }, batchWindowMs: 1 })
    const cites = prose(`First ${RECORD}, then ${MISSING}.`).filter((n) => n.type === "cite")
    assert.equal(cites.length, 2)
    const ids = cites.map((n) => n.data?.hProperties?.dataCiteId ?? "")
    for (const n of cites) assert.equal(n.data?.hProperties?.dataCiteVerify, "found")
    c.request(ids.map((canonical) => ({ kind: "tesseract.item", canonical })))
    await new Promise((r) => setTimeout(r, 5))
    assert.deepEqual(
      ids.map((id) => codeCandidateView(true, c.get("tesseract.item", id))),
      ["chip", "code"],
    )
    c.dispose()
  })
})

describe("a code-span chip is seen and named without its backticks, copied and dragged as before", () => {
  // Stand-ins for the Torque task and Tesseract item kinds: what matters is the span's shape.
  const registry = createDefaultRefRegistry()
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
  /** The cite remarkCite makes of `value` in backticks: its attributes and its written text. */
  const cite = (value: string) => {
    const tree = { type: "root", children: [{ type: "paragraph", children: [{ type: "inlineCode", value }] }] }
    citeTransform(registry, tree)
    const n = tree.children[0].children[0] as {
      data?: { hProperties?: Record<string, string> }
      children?: { type: string; value?: string }[]
    }
    return { props: n.data?.hProperties ?? {}, written: n.children?.[0]?.value ?? "" }
  }
  /**
   * What the chip (CiteRef) makes of a label and the reference as written: the text it shows, its
   * accessible name, what a copy of the text around it gives, and its drag payload.
   */
  const drawn = (kindLabel: string, kind: string, canonical: string, raw: string, label: string) => ({
    text: label,
    name: `${kindLabel}: ${label}`,
    copy: citeCopyText(raw, label),
    drag: { kind, canonical, raw, label },
  })

  it("a Torque task in code: no backticks seen or named; copied and dragged with them", () => {
    const { props, written } = cite("CW-20990101-0018")
    assert.equal(props.dataCiteKind, "torque.task")
    assert.equal(props.dataCiteId, "CW-20990101-0018")
    assert.equal(written, "`CW-20990101-0018`", "the reference as written, unchanged")
    const chip = drawn("Torque task", "torque.task", props.dataCiteId, written, props.dataCiteLabel)
    assert.equal(chip.text, "CW-20990101-0018")
    assert.equal(chip.name, "Torque task: CW-20990101-0018")
    assert.equal(chip.copy, "`CW-20990101-0018`")
    assert.deepEqual(chip.drag, {
      kind: "torque.task",
      canonical: "CW-20990101-0018",
      raw: "`CW-20990101-0018`",
      label: "CW-20990101-0018",
    })
  })
  it("a kind's own chip label still wins", () => {
    const r = createDefaultRefRegistry()
    r.register({
      id: "sample.prefixed",
      label: "Sample",
      priority: 70,
      scan: (text) =>
        [...text.matchAll(/sample:(\w+)/g)].map((m) => ({
          start: m.index,
          end: m.index + m[0].length,
          canonical: m[1],
        })),
      chipLabel: (ref) => `Sample ${ref.canonical}`,
    })
    const tree = {
      type: "root",
      children: [{ type: "paragraph", children: [{ type: "inlineCode", value: "sample:abc" }] }],
    }
    citeTransform(r, tree)
    const n = tree.children[0].children[0] as { data?: { hProperties?: Record<string, string> } }
    assert.equal(n.data?.hProperties?.dataCiteLabel, "Sample abc")
  })
  it("a bare ULID in code: unchanged, the span's own text throughout", () => {
    const span = "07ZZZZZZZZZZZZZZZZZZZZZZZ1"
    const { props } = cite(span)
    assert.equal(props.dataCiteVerify, "found")
    assert.equal(props.dataCiteLabel, span, "never backticked")
    const { raw, label } = codeCandidateChip(span)
    const chip = drawn("Tesseract item", "tesseract.item", span, raw, label)
    assert.equal(chip.text, span)
    assert.equal(chip.name, `Tesseract item: ${span}`)
    assert.equal(chip.copy, span)
    assert.deepEqual(chip.drag, { kind: "tesseract.item", canonical: span, raw: span, label: span })
  })
})

describe("an owner's sent message labels a code-span reference as written", () => {
  const registry = createDefaultRefRegistry()
  registry.register({
    id: "tesseract.item",
    label: "Tesseract item",
    priority: 70,
    scan: (text) =>
      [...text.matchAll(/(?:tesseract(?:\.item)?:)?([0-7][0-9A-HJKMNP-TV-Z]{25})/g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        canonical: m[1],
      })),
    chipLabel: (ref) => `${ref.canonical.slice(0, 4)}…${ref.canonical.slice(-4)}`,
  })
  const ref = (text: string) => {
    const s = citeSegments(text, registry).find((x) => x.type === "ref")
    assert.ok(s && s.type === "ref", text)
    return s
  }
  const ULID = "07ZZZZZZZZZZZZZZZZZZZZZZZ1"
  it("an explicit reference in backticks: as written without its backticks; rendered, the kind's label", () => {
    for (const written of [`tesseract:${ULID}`, `tesseract.item:${ULID}`]) {
      const s = ref(`See \`${written}\` now`)
      assert.equal(s.raw, `\`${written}\``, "copied and dragged with its backticks")
      assert.equal(citeSegmentLabel(s, true), written, "as written")
      assert.equal(citeSegmentLabel(s, false), "07ZZ…ZZZ1", "as the rendered Markdown labels it")
    }
  })
  it("the same reference in prose: as written, the text itself; rendered, the chip's own label", () => {
    const s = ref(`See tesseract:${ULID} now`)
    assert.equal(citeSegmentLabel(s, true), `tesseract:${ULID}`)
    assert.equal(citeSegmentLabel(s, false), undefined)
  })
})
