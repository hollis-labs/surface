// The slots a reference's card and record are filled from, and the templates for references to a
// file or an address by what the file is (content.ts). Pure: no React, so it is tested in Node.
import { type CiteContent, contentTypeOf, languageOf } from "./content.ts"
import type { RefEntity, RefIdentity } from "./core/index.ts"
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
  | { type: "markdown"; text: string }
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

/** The file's text as far as it is known: the whole record, or the preview's lines. */
function textOf(entity: RefEntity | undefined, record?: CiteRecord | null): string | undefined {
  if (record?.body) return record.body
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
  entity: RefEntity | undefined,
  record: CiteRecord | null | undefined,
  lang: string | undefined,
  max?: number,
): CiteVisual | undefined {
  const p = record?.preview ?? entity?.preview
  if (p?.kind === "text" && p.lines?.length) {
    const start = p.start ?? 1
    const from = p.markStart ? Math.max(0, Math.min(p.markStart - start, p.lines.length) - 1) : 0
    const lines = max ? p.lines.slice(from, from + max) : p.lines
    return {
      type: "code",
      code: lines.join("\n"),
      lang,
      start: start + (max ? from : 0),
      mark: p.markStart ? [p.markStart, p.markEnd ?? p.markStart] : undefined,
    }
  }
  const text = record?.body
  return text ? { type: "code", code: text, lang, start: 1 } : undefined
}

/** Slots for a reference to a file or an address, by what the file is. */
export function contentSlots(
  ref: RefIdentity,
  entity: RefEntity | undefined,
  record?: CiteRecord | null,
): CiteSlotData {
  const typed = contentTypeOf(ref, record ?? entity)
  // A reference that cites lines of a document points at its source: shown as code, those lines marked.
  const cited = Boolean((record ?? entity)?.preview?.markStart)
  const content: CiteContent = cited && (typed === "markdown" || typed === "json") ? "code" : typed
  // The bytes to draw (media, a page) may be the app's own download route; the address offered as
  // the reference's link (Open, Copy link, the header) is only a real one: the URL, or where it lives.
  const src = contentURL(ref, record ?? entity)
  const url = ref.kind === "url" ? ref.canonical : (record ?? entity)?.url
  const title = record?.title || entity?.title || ref.canonical
  const name = findField(record ?? entity, "Path") ?? entity?.url ?? ref.canonical
  const text = textOf(entity, record)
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
        tabs.push({ id: "document", title: "Document", visual: { type: "markdown", text } })
        tabs.push({ id: "source", title: "Source", visual: { type: "code", code: text, lang: "markdown", start: 1 } })
      }
      return { ...base, visual: text ? { type: "markdown", text } : undefined, tabs: tabs.length ? tabs : undefined }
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
      const preview = codeVisual(entity, record, lang, PREVIEW_LINES)
      const full = codeVisual(entity, record, lang)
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
