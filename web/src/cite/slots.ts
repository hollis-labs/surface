// The slots a reference's card and record are filled from, and the templates for references to a
// file or an address by what the file is (content.ts). Pure: no React, so it is tested in Node.
import { type CiteContent, contentTypeOf, extOf, languageOf } from "./content.ts"
import type { RefEntity, RefIdentity, RefPreview } from "./core/index.ts"
import { previewCode } from "./preview-code.ts"
import type { CiteRecord } from "./store.ts"
import { parseJSONDocument } from "./structured.ts"

/** A tone for a status or a meter (the registry card's CiteTone). */
export type CiteTone = "neutral" | "info" | "success" | "warning" | "danger"

export type CiteVisual =
  | {
      type: "meter"
      value: number
      max: number
      label: string
      tone?: CiteTone
    }
  | {
      type: "code"
      code: string
      lang?: string
      /** The first line's number in the file; absent: the code is shown as text (numbered already). */
      start?: number
      /** The cited lines, inclusive. */
      mark?: [number, number]
    }
  | {
      type: "state"
      label: string
      detail?: string
      tone?: CiteTone
    }
  | {
      type: "thumbnail"
      src: string
      alt?: string
    }
  | { type: "page"; title: string; src?: string; srcDoc?: string }
  | { type: "markdown"; text: string; base?: string }
  | { type: "json"; text: string }
  | { type: "image"; src: string; alt: string }
  | { type: "video"; src: string; title: string; poster?: string }
  | { type: "audio"; src: string; title: string }
  | { type: "web"; url: string }

export interface CiteRowItem {
  id: string
  label: string
  status?: { label: string; tone?: CiteTone }
  meta?: string
}

export interface CiteDetailSection {
  id: string
  title: string
  rows?: CiteRowItem[]
  markdown?: string
  /** The content itself, drawn at full size (a page, the source, the player). */
  visual?: CiteVisual
  /** A JSON document's fields, laid out to be read. */
  fields?: string
}

export interface CiteSlotData {
  lead?: string
  visual?: CiteVisual
  facts?: { label: string; value: string; mono?: boolean }[]
  excerpt?: string
  sections?: CiteDetailSection[]
  /** Detail tabs that show the content itself; they replace Overview and Raw. */
  tabs?: CiteDetailSection[]
  /** What the reference is (content.ts), for the card's actions. */
  content?: CiteContent
  /** Where the thing itself is, for Open and Copy link. */
  url?: string
}

export type CiteTemplate = (ref: RefIdentity, entity: RefEntity | undefined, record?: CiteRecord | null) => CiteSlotData

export function findField(entity: RefEntity | undefined, label: string): string | undefined {
  return entity?.fields?.find((f) => f.label.toLowerCase() === label.toLowerCase())?.value
}

// 3. Files / Path and artifacts: the file's own preview (cited lines marked, or an image)

/** The visual for a file's preview: its image, or its lines. */
export function previewVisual(entity: RefEntity | undefined, alt: string): CiteVisual | undefined {
  const p = entity?.preview
  if (p?.kind === "image" && p.image) return { type: "thumbnail", src: p.image, alt }
  if (p?.kind === "text" && p.lines?.length) return { type: "code", code: previewCode(p) }
  return undefined
}

/** What a record says about itself that tells its body's wrapping apart from the file's own text. */
export interface RecordInfo {
  /** Names the file goes by (its path, its chip label, its address); the first with an extension decides. */
  names?: (string | undefined)[]
  preview?: RefPreview
  /** The record's own address. */
  url?: string
  /** Which producer wrote the body: the artifacts service's (module/artifacts.go) or the Files module's. */
  producer?: "artifact" | "files"
  /** The file's size in bytes, at least (from its Size fact), when known. */
  size?: number
}

/** The least number of bytes a Size fact ("470 B", "1.5 KB") can stand for. */
export function sizeAtLeast(fact: string | undefined): number | undefined {
  const m = /^(\d+(?:\.\d+)?) (B|KB|MB|GB)$/.exec(fact?.trim() ?? "")
  if (!m) return undefined
  const n = Number(m[1])
  const unit = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[m[2] as "B" | "KB" | "MB" | "GB"]
  return m[2] === "B" ? n : Math.floor((n - 0.05) * unit)
}

const extOfName = (names: (string | undefined)[] = []) => {
  for (const n of names) {
    const e = extOf(n)
    if (e) return e
  }
  return ""
}

/** The Files module's cited block for a preview, byte for byte (modules/files/cite.go, citedBlock). */
export function citedBlock(p: RefPreview): string | undefined {
  const mark = p.markStart
  if (!mark || !p.lines?.length) return undefined
  const start = p.start ?? 1
  const end = p.markEnd ?? mark
  const width = String(start + p.lines.length).length
  let ticks = "```"
  for (const l of p.lines) while (l.includes(ticks)) ticks += "`"
  const rows = p.lines.map((l, i) => {
    const n = start + i
    return `${n >= mark && n <= end ? "▌" : " "} ${String(n).padStart(width)}  ${l}\n`
  })
  const head = `**Cited: line ${mark}${end > mark ? ` to ${end}` : ""}**\n\n`
  return `${head}${ticks}\n${rows.join("")}${ticks}`
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * A record's body as the file's own text. The server's records wrap it for reading as Markdown, in
 * exact, known places (module/artifacts.go Resolved.body; modules/files cite.go citeBody, citedBlock,
 * fence): the Files module's cited block before "**The file**"; a fence around any file that is not
 * Markdown, opened with the file's own extension at the very start; and notes after it. Only those
 * are taken off, matched by where they are and by what the record says about itself (its extension,
 * its preview, its address), never by what the text contains: a Markdown file is its own source, a
 * "**Files**" paragraph or a fenced example in it stay. Undefined when the body holds no file text.
 */
export function recordText(
  body: string | undefined,
  info: RecordInfo = {},
): { text: string; lang?: string; truncated: boolean } | undefined {
  const p = info.preview
  if (p?.kind === "image") return undefined
  // The artifacts service's record (module/artifacts.go) is its preview's lines, fenced or not, with
  // notes and a list of sibling files after them. The lines are the source as far as it is available,
  // so they are taken as they are, and nothing of the body is guessed at.
  if (info.producer === "artifact") {
    if (p?.kind !== "text" || !p.lines?.length) return undefined
    const ext = extOfName(info.names)
    return {
      text: p.lines.join("\n"),
      lang: ext === "md" || ext === "markdown" ? "markdown" : ext || undefined,
      truncated: Boolean(p.truncated),
    }
  }
  if (!body) return undefined
  let s = body
  // The Files module's cited lines, exactly as it writes them, then the whole file (or only a link to it).
  const cited = p ? citedBlock(p) : undefined
  if (cited && s.startsWith(cited)) {
    const rest = s.slice(cited.length)
    if (!rest.startsWith("\n\n**The file**\n\n")) return undefined
    s = rest.slice("\n\n**The file**\n\n".length)
  }
  if (s === "This file cannot be shown as text here. Open it in Files.") return undefined
  let truncated = false
  const ext = extOfName(info.names)
  if (ext === "md" || ext === "markdown") {
    // A Markdown file is its own source. The Files module adds one note when it cut the text short;
    // the same words can be the author's own last paragraph, so it comes off only when the file is
    // larger than what is shown (its Size fact), never on the words alone.
    const note = "\n\n…(the rest is in Files)"
    if (s.endsWith(note) && info.size !== undefined) {
      // A whole file is exactly the body; a cut one is larger than everything shown, note included.
      const shown = new TextEncoder().encode(s).length
      if (info.size > shown + 8) {
        s = s.slice(0, -note.length)
        truncated = true
      }
    }
    return { text: s, lang: "markdown", truncated }
  }
  // Anything else is fenced, at the very start, with the file's own extension; the closing fence is the
  // first line of as many backticks followed by the end or a note (the producer chose ticks the text lacks).
  const open = /^(`{3,})([^\n`]*)\n/.exec(s)
  if (!open || (open[2] ?? "") !== ext) return { text: s, truncated }
  const ticks = open[1] as string
  const inner = s.slice(open[0].length)
  let at = inner.indexOf(`\n${ticks}`)
  while (at >= 0) {
    const after = inner.slice(at + 1 + ticks.length)
    if (after === "" || after.startsWith("\n\n")) {
      truncated = after.startsWith("\n\n…")
      return { text: inner.slice(0, at), lang: ext || undefined, truncated }
    }
    at = inner.indexOf(`\n${ticks}`, at + 1)
  }
  // An empty file: the fences with nothing between.
  if (inner === ticks || inner.startsWith(`${ticks}\n\n`)) return { text: "", lang: ext || undefined, truncated }
  return { text: s, truncated }
}

/** What a record and its reference say about the record's body (recordText). */
export function recordInfo(ref: RefIdentity, entity?: RefEntity, record?: CiteRecord | null): RecordInfo {
  const e = record ?? entity
  return {
    names: [findField(e, "Path"), e?.chipLabel, e?.url, ref.canonical, e?.title],
    preview: record?.preview ?? entity?.preview,
    url: e?.url,
    producer:
      ref.kind === "artifact" || ref.kind === "artifact.preview"
        ? "artifact"
        : ref.kind === "path" || ref.kind === "path.relative" || ref.kind.startsWith("files.")
          ? "files"
          : undefined,
    size: sizeAtLeast(findField(e, "Size")),
  }
}

/** The file's text as far as it is known: the whole record's, or the preview's lines. */
function textOf(ref: RefIdentity, entity: RefEntity | undefined, record?: CiteRecord | null): string | undefined {
  const whole = recordText(record?.body, recordInfo(ref, entity, record))
  if (whole) return whole.text
  const p = record?.preview ?? entity?.preview
  return p?.kind === "text" && p.lines?.length ? p.lines.join("\n") : undefined
}

/** Where the thing itself is: the address, the artifact's file, or the original bytes. */
export function contentURL(ref: RefIdentity, entity?: RefEntity): string | undefined {
  if (ref.kind === "url") return ref.canonical
  const raw =
    entity?.preview?.full ??
    entity?.url ??
    entity?.download?.replace(/([?&])download=1(&|$)/, "$1").replace(/[?&]$/, "")
  return raw || undefined
}

export const PREVIEW_LINES = 6

/** A preview of text as code: the cited lines and what precedes them, highlighted. */
function codeVisual(
  ref: RefIdentity,
  entity: RefEntity | undefined,
  record: CiteRecord | null | undefined,
  lang: string | undefined,
  max?: number,
): CiteVisual | undefined {
  const p = record?.preview ?? entity?.preview
  const mark: [number, number] | undefined = p?.markStart ? [p.markStart, p.markEnd ?? p.markStart] : undefined
  // The full view is the whole file when the record has it, with the cited lines marked in it.
  const whole = max ? undefined : recordText(record?.body, recordInfo(ref, entity, record))
  if (whole) return { type: "code", code: whole.text, lang: lang ?? whole.lang, start: 1, mark }
  if (p?.kind === "text" && p.lines?.length) {
    const start = p.start ?? 1
    const from = p.markStart ? Math.max(0, Math.min(p.markStart - start, p.lines.length) - 1) : 0
    const lines = max ? p.lines.slice(from, from + max) : p.lines
    return { type: "code", code: lines.join("\n"), lang, start: start + (max ? from : 0), mark }
  }
  return undefined
}

/** What a record's fence says its text is, for an artifact or file whose name does not say. */
const FENCE_CONTENT: Record<string, CiteContent> = {
  json: "json",
  jsonl: "json",
  html: "html",
  htm: "html",
  md: "markdown",
  markdown: "markdown",
}

/** Slots for a reference to a file or an address, by what the file is. */
export function contentSlots(
  ref: RefIdentity,
  entity: RefEntity | undefined,
  record?: CiteRecord | null,
): CiteSlotData {
  const byName = contentTypeOf(ref, record ?? entity)
  // The fence is the record's word when the name says nothing (an artifact with no extension).
  const fenced = recordText(record?.body, recordInfo(ref, entity, record))?.lang
  const named = Boolean(extOf(ref.canonical) || extOf(findField(record ?? entity, "Path")))
  const typed: CiteContent =
    fenced && !named && byName !== "web" && byName !== "record"
      ? (FENCE_CONTENT[fenced] ?? "code")
      : fenced && byName === "record" && FENCE_CONTENT[fenced]
        ? (FENCE_CONTENT[fenced] as CiteContent)
        : byName
  // A reference that cites lines of a document points at its source: shown as code, those lines marked.
  const cited = Boolean((record ?? entity)?.preview?.markStart)
  const content: CiteContent = cited && (typed === "markdown" || typed === "json") ? "code" : typed
  // The bytes to draw (media, a page) may be the app's own download route; the address offered as
  // the reference's link (Open, Copy link, the header) is only a real one: the URL, or where it lives.
  const src = contentURL(ref, record ?? entity)
  const url = ref.kind === "url" ? ref.canonical : (record ?? entity)?.url
  const title = record?.title || entity?.title || ref.canonical
  const name = findField(record ?? entity, "Path") ?? entity?.url ?? ref.canonical
  const text = textOf(ref, entity, record)
  const base: CiteSlotData = { lead: entity?.subtitle, facts: entity?.fields, content, url }
  switch (content) {
    case "html": {
      const page: CiteVisual | undefined = src
        ? { type: "page", title, src }
        : text
          ? { type: "page", title, srcDoc: text }
          : undefined
      const tabs: CiteDetailSection[] = []
      if (page) tabs.push({ id: "page", title: "Page", visual: page })
      if (text)
        tabs.push({ id: "source", title: "Source", visual: { type: "code", code: text, lang: "html", start: 1 } })
      return { ...base, visual: page, tabs: tabs.length ? tabs : undefined }
    }
    case "markdown": {
      const tabs: CiteDetailSection[] = []
      if (text) {
        tabs.push({ id: "document", title: "Document", visual: { type: "markdown", text, base: url ?? src } })
        tabs.push({ id: "source", title: "Source", visual: { type: "code", code: text, lang: "markdown", start: 1 } })
      }
      return {
        ...base,
        visual: text ? { type: "markdown", text, base: url ?? src } : undefined,
        tabs: tabs.length ? tabs : undefined,
      }
    }
    case "json": {
      const tabs: CiteDetailSection[] = []
      if (text) {
        if (parseJSONDocument(text)) tabs.push({ id: "fields", title: "Fields", fields: text })
        tabs.push({ id: "json", title: "JSON", visual: { type: "json", text } })
      }
      return { ...base, visual: text ? { type: "json", text } : undefined, tabs: tabs.length ? tabs : undefined }
    }
    case "code": {
      const lang = languageOf(name)
      const preview = codeVisual(ref, entity, record, lang, PREVIEW_LINES)
      const full = codeVisual(ref, entity, record, lang)
      return { ...base, visual: preview, tabs: full ? [{ id: "code", title: "Code", visual: full }] : undefined }
    }
    case "image": {
      const thumb = (record ?? entity)?.preview?.image ?? src
      const full = src ?? thumb
      return {
        ...base,
        visual: thumb ? { type: "image", src: thumb, alt: title } : undefined,
        tabs: full ? [{ id: "image", title: "Image", visual: { type: "image", src: full, alt: title } }] : undefined,
      }
    }
    case "video":
    case "audio": {
      const player: CiteVisual | undefined = src
        ? content === "video"
          ? { type: "video", src, title }
          : { type: "audio", src, title }
        : undefined
      return { ...base, visual: player, tabs: player ? [{ id: "player", title: "Player", visual: player }] : undefined }
    }
    case "web":
      return { ...base, lead: undefined, visual: { type: "web", url: ref.canonical } }
    default:
      return {
        lead: entity?.subtitle,
        visual: previewVisual(record ?? entity, title),
        facts: entity?.fields,
        excerpt: entity?.preview ? undefined : entity?.description,
        content,
        url,
      }
  }
}

/**
 * A file's or an address's own text is drawn as what it is (the page, the code); it is never the
 * card's description, which for these is only what a template says about it.
 */
export const isFileContent = (slots: { content?: string }) => Boolean(slots.content && slots.content !== "record")

/** A link written relative to a document (`./b.md`, `img/a.png`) as it is in the document's own place. */
export function resolveAgainst(href: string | undefined, base: string): string | undefined {
  if (!href || href.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return href
  try {
    return new URL(href, base).href
  } catch {
    return href
  }
}
