/**
 * remarkCite: references in Markdown become cite elements, which the Markdown component's
 * `cite` entry draws as chips (./markdown.tsx). Dependency-free: it walks mdast as plain
 * objects, so it is tested with node:test and needs no unified types.
 *
 * - Prose: each text node is split into text and references. Text inside a link stays as it is.
 * - Links: `[label](tach:<service>/<id>)` becomes a chip with that label; a bare URL (an autolink,
 *   its text the URL itself) becomes a chip, and so does a link that is a reference of another
 *   kind (a fragment's reader link). A labelled link to a web page stays a link.
 * - Code, fenced or inline, is left alone: what is in code is shown as written. Two exceptions,
 *   both for inline code that is wholly one reference:
 *   - a file reference that cannot be written bare — a path with spaces, or one on a named machine
 *     (`` `box-2:/data/My Report.md` ``) — is that reference;
 *   - an identifier of another kind (`` `CW-20990101-0018` ``, `` `registry:project:app` ``,
 *     `` `owner/repo#12` ``, `` `tesseract:<id>` ``) is that reference, since agents often set ids
 *     in code. A bare ULID could as well be a run or turn id: it stays code, marked, and the page
 *     makes it a chip only once it resolves to a record (./code-candidate.ts).
 *     Web addresses, other paths and live previews stay code: in code they are usually a command,
 *     a placeholder or an example.
 *
 * A chip made from a link keeps the link's target (data-cite-href), so copying the text gives
 * back what was written (./copy.ts) and not only the chip's short label.
 */
import { OPAQUE_CODE_ID } from "./code-candidate.ts"
import {
  ARTIFACT_PREVIEW_KIND,
  detect,
  detectRefs,
  inlineCodeSpans,
  type Machines,
  PATH_KIND,
  parseFileRef,
  parseMachines,
  parseTachHref,
  RELATIVE_PATH_KIND,
  type RefRegistry,
  type RefSegment,
} from "./core/index.ts"

interface MdNode {
  type: string
  value?: string
  url?: string
  children?: MdNode[]
  data?: Record<string, unknown>
}

/** The element the plugin makes, and the attributes it carries. */
export const CITE_ELEMENT = "cite"
export const CITE_ATTR = {
  kind: "data-cite-kind",
  id: "data-cite-id",
  label: "data-cite-label",
  mono: "data-cite-mono",
  href: "data-cite-href",
  /** The reference's meta (a file's cited line or range), as JSON. */
  meta: "data-cite-meta",
  /** "found": a chip only once it resolves to a record; its content (the inline code, or the text) until then. */
  verify: "data-cite-verify",
} as const

function citeNode(
  kind: string,
  canonical: string,
  raw: string,
  label?: string,
  mono?: boolean,
  href?: string,
  meta?: Readonly<Record<string, string | number>>,
): MdNode {
  const props: Record<string, string> = { dataCiteKind: kind, dataCiteId: canonical }
  if (meta && Object.keys(meta).length) props.dataCiteMeta = JSON.stringify(meta)
  if (label) props.dataCiteLabel = label
  if (mono) props.dataCiteMono = "true"
  if (href) props.dataCiteHref = href
  return { type: "cite", data: { hName: CITE_ELEMENT, hProperties: props }, children: [{ type: "text", value: raw }] }
}

function textOf(n: MdNode): string {
  if (typeof n.value === "string") return n.value
  return (n.children ?? []).map(textOf).join("")
}

const SKIP = new Set(["code", "inlineCode", "html", "definition", "linkReference", "imageReference", "image", "cite"])

/** What the transform reads besides the kinds. */
export interface CiteTransformOptions {
  /** The machines files are cited on, for a file reference in inline code. */
  machines?: () => Machines
}

/** Inline code that is one file reference only a code span can hold: with spaces, or on a machine. */
function codeFileRef(value: string, machines: Machines) {
  const ref = parseFileRef(value, machines)
  if (!ref) return null
  return ref.meta.style === "machine" || /\s/.test(value.trim()) ? ref : null
}

/** Kinds inline code never becomes: links, paths (read only as above) and live previews. */
const CODE_LITERAL_KINDS = new Set(["url", PATH_KIND, RELATIVE_PATH_KIND, ARTIFACT_PREVIEW_KIND])

/** Inline code that is wholly one identifier: one reference spanning all of it, not a web address. */
function codeIdRef(value: string, registry: RefRegistry): RefSegment | null {
  if (!value || value.length > 512 || /\s/.test(value) || /^https?:/i.test(value)) return null
  const refs = detectRefs(value, registry, { skipCode: false })
  if (refs.length !== 1) return null
  const [ref] = refs
  return ref.start === 0 && ref.end === value.length && !CODE_LITERAL_KINDS.has(ref.kind) ? ref : null
}

/** The transform, over a registry of kinds. */
export function citeTransform(registry: RefRegistry, tree: MdNode, opts: CiteTransformOptions = {}): void {
  const machines = opts.machines?.() ?? parseMachines()
  const walk = (parent: MdNode) => {
    const kids = parent.children
    if (!kids) return
    const out: MdNode[] = []
    for (const n of kids) {
      if (n.type === "inlineCode" && n.value && registry.get(PATH_KIND)) {
        const ref = codeFileRef(n.value, machines)
        if (ref) {
          // As written, backticks and all: a copy or a drag gives back a reference that reads again.
          out.push(citeNode(PATH_KIND, ref.canonical, `\`${n.value}\``, undefined, true, undefined, ref.meta))
          continue
        }
      }
      if (n.type === "inlineCode" && n.value) {
        const ref = codeIdRef(n.value, registry)
        if (ref && OPAQUE_CODE_ID.test(n.value)) {
          // The code itself is the content: the page shows it as it is unless a record is found.
          const cite = citeNode(ref.kind, ref.canonical, n.value, n.value, true, undefined, ref.meta)
          ;(cite.data?.hProperties as Record<string, string>).dataCiteVerify = "found"
          cite.children = [n]
          out.push(cite)
          continue
        }
        if (ref) {
          // Copied and dragged as written, backticks and all; seen and named without them, as the
          // kind labels it (or the code's own text).
          const label = registry.get(ref.kind)?.chipLabel?.(ref, n.value) ?? n.value
          out.push(citeNode(ref.kind, ref.canonical, `\`${n.value}\``, label, true, undefined, ref.meta))
          continue
        }
      }
      if (SKIP.has(n.type)) {
        out.push(n)
        continue
      }
      if (n.type === "text" && n.value) {
        for (const s of detect(n.value, registry, { skipCode: false })) {
          if (s.type === "text") {
            out.push({ type: "text", value: s.text })
          } else if (OPAQUE_CODE_ID.test(s.raw)) {
            // A bare ULID in prose may as well be a run or turn id, as in code: it is shown as the
            // text it was written as unless a record is found. Prefixed forms are always chips.
            const cite = citeNode(s.kind, s.canonical, s.raw, undefined, true, undefined, s.meta)
            ;(cite.data?.hProperties as Record<string, string>).dataCiteVerify = "found"
            out.push(cite)
          } else {
            out.push(citeNode(s.kind, s.canonical, s.raw, undefined, undefined, undefined, s.meta))
          }
        }
        continue
      }
      if (n.type === "link") {
        const label = textOf(n).trim()
        const tach = parseTachHref(n.url, registry)
        if (tach) {
          out.push(citeNode(tach.kind, tach.canonical, label || tach.canonical, label || undefined, false, n.url))
          continue
        }
        const url = n.url ?? ""
        const refs = url ? detectRefs(url, registry, { skipCode: false }) : []
        const whole = refs.length === 1 && refs[0].start === 0 && refs[0].end === url.length ? refs[0] : null
        // A bare URL (its text is the address), or a link that is a reference of another kind.
        const bare =
          label === url ||
          label === url.replace(/^mailto:/, "") ||
          `https://${label}` === url ||
          `http://${label}` === url
        if (whole && (whole.kind !== "url" || bare)) {
          out.push(
            citeNode(whole.kind, whole.canonical, label || whole.raw, bare ? undefined : label, false, url, whole.meta),
          )
          continue
        }
        out.push(n) // a labelled link to a page: a link; its text is left alone
        continue
      }
      walk(n)
      out.push(n)
    }
    parent.children = out
  }
  walk(tree)
}

/** A remark plugin over a registry: `remarkPlugins={[createRemarkCite(registry)]}`. */
export function createRemarkCite(registry: RefRegistry, opts: CiteTransformOptions = {}) {
  return function remarkCite() {
    return (tree: unknown) => citeTransform(registry, tree as MdNode, opts)
  }
}

// ---- the same, over plain text ----

/** A reference in plain text, as the Markdown transform makes it. */
export type CiteRefSegment = RefSegment & {
  /** A chip only once it resolves to a record; its text as written until then. */
  verify?: true
  /** What the chip says: a code span's reference, without its backticks. */
  label?: string
  /** A code span's text as written, without its backticks: what an as-written chip says. */
  written?: string
  mono?: true
}

/** Plain text in text and reference segments, as citeTransform reads it. */
export type CiteSegment = { type: "text"; text: string; start: number; end: number } | CiteRefSegment

/**
 * The references in plain text (a composer's draft, an owner's sent message) exactly as the Markdown
 * transform makes them: a bare ULID, in prose or alone in a code span, is a chip only once it
 * resolves; a code span that is wholly one reference is that reference, labelled without its
 * backticks; other code is text. Segments concatenate back to the text.
 */
export function citeSegments(text: string, registry: RefRegistry, opts: CiteTransformOptions = {}): CiteSegment[] {
  if (!text) return []
  const refs: CiteRefSegment[] = []
  for (const r of detectRefs(text, registry))
    refs.push(OPAQUE_CODE_ID.test(r.raw) ? { ...r, verify: true, mono: true } : r)
  const spans = inlineCodeSpans(text)
  const machines = spans.length ? (opts.machines?.() ?? parseMachines()) : undefined
  for (const [start, end] of spans) {
    const raw = text.slice(start, end)
    const run = /^`+/.exec(raw)?.[0].length ?? 1
    let value = raw.slice(run, raw.length - run)
    // As CommonMark reads a code span: one space either side is padding when both are there.
    if (value.length > 2 && value.startsWith(" ") && value.endsWith(" ") && value.trim()) value = value.slice(1, -1)
    if (!value) continue
    const at = { type: "ref" as const, raw, start, end, mono: true as const, written: value }
    const file = machines && registry.get(PATH_KIND) ? codeFileRef(value, machines) : null
    if (file) {
      refs.push({ ...at, kind: PATH_KIND, canonical: file.canonical, meta: file.meta })
      continue
    }
    const ref = codeIdRef(value, registry)
    if (!ref) continue
    const meta = ref.meta ? { meta: ref.meta } : {}
    if (OPAQUE_CODE_ID.test(value)) {
      refs.push({ ...at, kind: ref.kind, canonical: ref.canonical, verify: true, ...meta })
      continue
    }
    const label = registry.get(ref.kind)?.chipLabel?.(ref, value) ?? value
    refs.push({ ...at, kind: ref.kind, canonical: ref.canonical, label, ...meta })
  }
  refs.sort((a, b) => a.start - b.start)
  const out: CiteSegment[] = []
  let pos = 0
  for (const r of refs) {
    if (r.start < pos) continue
    if (r.start > pos) out.push({ type: "text", text: text.slice(pos, r.start), start: pos, end: r.start })
    out.push(r)
    pos = r.end
  }
  if (pos < text.length) out.push({ type: "text", text: text.slice(pos), start: pos, end: text.length })
  return out
}

/**
 * What a plain-text reference's chip says. As written (an owner's own message), exactly what was
 * written: a code span's text without its backticks, else the text itself. Otherwise the code span's
 * label as the Markdown transform gives it, or the chip's own (undefined).
 */
export function citeSegmentLabel(s: CiteRefSegment, asWritten?: boolean): string | undefined {
  return asWritten ? (s.written ?? s.raw) : s.label
}
