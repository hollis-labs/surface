// What a reference's content is (a page, Markdown, code, JSON, an image, a video, a sound, a web
// page) so its preview can be drawn as that thing rather than as text. Only references to a file
// or an address have a content type; a record (a task, a pull request, a handoff, a session) is
// drawn as its own facts. Pure: no React, no network.
import type { RefEntity, RefIdentity } from "./core/index.ts"

export type CiteContent = "html" | "markdown" | "code" | "json" | "image" | "video" | "audio" | "web" | "record"

/** Kinds whose reference names a file or an address, and so has a content type. */
const FILE_KINDS = new Set(["path", "path.relative", "artifact", "artifact.preview", "url"])
const isFileKind = (kind: string) => FILE_KINDS.has(kind) || kind.startsWith("files.") || kind.startsWith("media.")

const EXT: Record<string, Exclude<CiteContent, "web" | "record" | "code">> = {
  html: "html",
  htm: "html",
  xhtml: "html",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  json: "json",
  jsonl: "json",
  ndjson: "json",
  geojson: "json",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  svg: "image",
  bmp: "image",
  ico: "image",
  mp4: "video",
  webm: "video",
  mov: "video",
  m4v: "video",
  ogv: "video",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
  ogg: "audio",
  oga: "audio",
  flac: "audio",
  aac: "audio",
  opus: "audio",
}

/** A source file's language by its extension (highlight.js names, as Markdown fences say them). */
const LANG: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  go: "go",
  py: "python",
  rs: "rust",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  css: "css",
  scss: "css",
  sql: "sql",
  php: "php",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  ini: "ini",
  conf: "ini",
  diff: "diff",
  patch: "diff",
  xml: "xml",
  html: "xml",
  htm: "xml",
  svg: "xml",
  md: "markdown",
  markdown: "markdown",
  json: "json",
  jsonl: "json",
  // Known but drawn plain where no grammar is bundled; a server highlighter may know them.
  java: "java",
  kt: "kotlin",
  swift: "swift",
  rb: "ruby",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  cs: "csharp",
  lua: "lua",
  vue: "vue",
  svelte: "svelte",
  dockerfile: "dockerfile",
  makefile: "makefile",
  txt: "text",
  log: "text",
}

/** The last path segment's extension, lower case, without what follows it (?query, #anchor, :line). */
export function extOf(name: string | undefined): string {
  if (!name) return ""
  let path = name
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(name)) {
    try {
      path = new URL(name).pathname
    } catch {
      return ""
    }
  }
  path = path.replace(/[?#].*$/, "").replace(/:\d+(?:[-:]\d+)?$/, "")
  const file = path.split("/").pop() ?? ""
  const lower = file.toLowerCase()
  if (lower === "dockerfile" || lower === "makefile") return lower
  const dot = file.lastIndexOf(".")
  return dot > 0 ? file.slice(dot + 1).toLowerCase() : ""
}

/** The language of a file by its name, for highlighting; undefined when it is not code. */
export function languageOf(name: string | undefined): string | undefined {
  return LANG[extOf(name)]
}

/** The names a reference may carry its file name in, most telling first. */
function names(ref: RefIdentity, entity?: RefEntity): string[] {
  const path = entity?.fields?.find((f) => f.label.toLowerCase() === "path")?.value
  return [path, entity?.url, ref.canonical, entity?.title].filter((s): s is string => Boolean(s))
}

/** The content a reference stands for, so its preview draws it as that. */
export function contentTypeOf(ref: RefIdentity, entity?: RefEntity): CiteContent {
  if (!isFileKind(ref.kind)) return "record"
  if (entity?.preview?.kind === "image") return "image"
  for (const n of names(ref, entity)) {
    const e = extOf(n)
    const t = EXT[e]
    if (t) return t
    if (LANG[e] && ref.kind !== "url") return "code"
  }
  // A live preview, or an artifact reference with no file named in it, is served as a page.
  if (ref.kind === "artifact.preview") return "html"
  if (ref.kind === "artifact" && !entity?.subtitle?.toLowerCase().startsWith("folder")) return "html"
  if (ref.kind === "url") return "web"
  return entity?.preview?.kind === "text" ? "code" : "record"
}

/** Media content: what a message's media strip shows. */
export const isMedia = (c: CiteContent): c is "image" | "video" | "audio" =>
  c === "image" || c === "video" || c === "audio"

/** A JSON text pretty-printed, or undefined when it does not parse (JSON Lines: each line). */
export function prettyJSON(text: string): string | undefined {
  const t = text.trim()
  if (!t) return undefined
  try {
    return JSON.stringify(JSON.parse(t), null, 2)
  } catch {
    const lines = t.split("\n").filter((l) => l.trim())
    if (lines.length < 2) return undefined
    try {
      return lines.map((l) => JSON.stringify(JSON.parse(l))).join("\n")
    } catch {
      return undefined
    }
  }
}
