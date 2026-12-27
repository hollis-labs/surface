import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { codeCandidateChip, codeCandidateView, OPAQUE_CODE_ID } from "./code-candidate.ts"
import { citeCopyText } from "./copy.ts"
import { createDefaultRefRegistry, createRefResolverClient, type KindResolver, type RefState } from "./core/index.ts"
import { citeTransform } from "./remark.ts"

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
