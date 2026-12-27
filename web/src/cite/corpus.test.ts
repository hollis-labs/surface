/**
 * The Cite detection corpus (./corpus.json): references as agents write them in chat, through the
 * page's detector (core/detect.ts) and the Markdown transform (remark.ts). This runs the cases the
 * page's own kinds answer (pull requests, commits, artifacts, previews, links and paths, and the
 * exported Tesseract and session detectors) and every case that must find nothing; the other
 * module kinds' cases run in the collection, against its scanners.
 *
 * A case marked after-cite-4 is a todo until the Cite 4 kinds land.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  createDefaultRefRegistry,
  createSessionKind,
  createTesseractKinds,
  detectRefs,
  parseMachines,
} from "./core/index.ts"
import { CITE_ATTR, citeSegments, createRemarkCite } from "./remark.ts"

/** [kind, canonical], and "if-found" for a chip only once it resolves. */
type Ref = [kind: string, canonical: string, condition?: "if-found"]
interface Case {
  id: string
  text: string
  refs: Ref[]
  remark?: Ref[]
  status?: "after-cite-4" | "undetected"
  reason?: string
}
interface Corpus {
  settings: {
    machines: string
    thisMachine: string
    artifactsUrl: string
    previewDomain: string
    repoShortcuts: string[]
  }
  cases: Case[]
}

const corpus = JSON.parse(readFileSync(new URL("./corpus.json", import.meta.url), "utf8")) as Corpus
const s = corpus.settings
const machines = () => parseMachines(s.machines, s.thisMachine)
const registry = createDefaultRefRegistry({
  repoShortcuts: () => s.repoShortcuts,
  machines,
  artifacts: () => ({ url: s.artifactsUrl, previewDomain: s.previewDomain }),
})
// The Tesseract and session detectors are exported for the modules that resolve those kinds,
// not registered by default; the corpus checks them here as a module would register them.
for (const kind of [...createTesseractKinds(), createSessionKind()]) registry.register(kind)
const kinds = new Set(registry.list().map((k) => k.id))
const remarkCite = createRemarkCite(registry, { machines })

const detected = (text: string): Ref[] => detectRefs(text, registry).map((r) => [r.kind, r.canonical])

/** The references the Markdown transform makes, in order, as [kind, canonical]. */
function remarked(md: string): Ref[] {
  const html = renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: [remarkGfm, remarkCite],
        components: {
          cite: ((p: Record<string, string>) =>
            `[[${p[CITE_ATTR.kind]}|${p[CITE_ATTR.id]}${p[CITE_ATTR.verify] ? "|if-found" : ""}]]`) as unknown as "cite",
        },
      },
      md,
    ),
  )
  const text = (v: string) =>
    v
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
  return [...html.matchAll(/\[\[([^|\]]*)\|([^|\]]*)(\|if-found)?\]\]/g)].map((m) =>
    m[3] ? [m[1], text(m[2]), "if-found"] : [m[1], text(m[2])],
  )
}

/**
 * The references plain text (a draft, an owner's sent message) shows, as [kind, canonical] and
 * "if-found" for a chip only once it resolves: what a rendered message would.
 */
const plain = (text: string): Ref[] =>
  citeSegments(text, registry, { machines }).flatMap((s): Ref[] =>
    s.type !== "ref" ? [] : [s.verify ? [s.kind, s.canonical, "if-found"] : [s.kind, s.canonical]],
  )

/** Markdown link syntax ([label](url)) is Markdown's own; plain text shows it as written. */
const markdownLink = (text: string) => /\]\(/.test(text)

/** A case is the page's when every reference it expects is of a kind the page itself has. */
const ours = (c: Case) => [...c.refs, ...(c.remark ?? [])].every(([kind]) => kinds.has(kind))

describe("the Cite detection corpus, page kinds", () => {
  const cases = corpus.cases.filter(ours)
  it("has page-kind cases and module-kind cases", () => {
    assert.ok(cases.length >= 30, `only ${cases.length} page-kind cases`)
    assert.ok(cases.length < corpus.cases.length, "no module-kind cases left for the collection")
  })
  for (const c of cases) {
    const todo = c.status === "after-cite-4" ? (c.reason ?? true) : undefined
    it(`detect: ${c.id}`, { todo }, () => assert.deepEqual(detected(c.text), c.refs, c.text))
    it(`remark: ${c.id}`, { todo }, () => assert.deepEqual(remarked(c.text), c.remark ?? c.refs, c.text))
    if (!markdownLink(c.text))
      it(`plain text, as rendered: ${c.id}`, { todo }, () =>
        assert.deepEqual(plain(c.text), c.remark ?? c.refs, c.text),
      )
  }
})

describe("the corpus itself", () => {
  it("gives every deliberately undetected case a reason, and ids are unique", () => {
    const ids = new Set<string>()
    for (const c of corpus.cases) {
      assert.ok(!ids.has(c.id), `repeated id ${c.id}`)
      ids.add(c.id)
      if (c.status) assert.ok(c.reason, `${c.id} needs a reason`)
    }
  })
})
