// Code highlighting for Cite previews and Markdown code blocks. An app may provide a highlighter
// (setCodeHighlighter): async, batched, by language, such as a server that asks a shared
// highlighting service. Without one, or when it fails or has no answer for a block, highlight.js
// (lowlight, the same grammars Markdown bundles) highlights in the page. Either way the result is
// lines of role-tagged tokens (code-lines), never HTML, so the palette colours it.
import type { Element, ElementContent, Root } from "hast"
import bash from "highlight.js/lib/languages/bash"
import css from "highlight.js/lib/languages/css"
import diff from "highlight.js/lib/languages/diff"
import go from "highlight.js/lib/languages/go"
import ini from "highlight.js/lib/languages/ini"
import javascript from "highlight.js/lib/languages/javascript"
import json from "highlight.js/lib/languages/json"
import markdown from "highlight.js/lib/languages/markdown"
import php from "highlight.js/lib/languages/php"
import python from "highlight.js/lib/languages/python"
import rust from "highlight.js/lib/languages/rust"
import sql from "highlight.js/lib/languages/sql"
import typescript from "highlight.js/lib/languages/typescript"
import xml from "highlight.js/lib/languages/xml"
import yaml from "highlight.js/lib/languages/yaml"
import { createLowlight } from "lowlight"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

export type CodeTokenRole = "keyword" | "string" | "number" | "comment" | "function" | "type" | "plain"
export interface CodeToken {
  text: string
  role?: CodeTokenRole
}
export type CodeTokenLines = CodeToken[][]

/** One block to highlight: its text and its language (a fence's info word or a file's language). */
export interface HighlightRequest {
  code: string
  lang: string
}

/**
 * An app's highlighter: answers a batch of blocks, in order, with each block's lines of tokens, or
 * null for one it could not highlight (it is then highlighted in the page). A rejected promise
 * means the whole batch falls back.
 */
export type CodeHighlighter = (blocks: HighlightRequest[]) => Promise<(CodeTokenLines | null)[]>

let highlighter: CodeHighlighter | null = null
const listeners = new Set<() => void>()

/** Install (or with null, remove) the app's highlighter. Code already drawn is highlighted again. */
export function setCodeHighlighter(fn: CodeHighlighter | null): () => void {
  highlighter = fn
  cache.clear()
  for (const l of listeners) l()
  return () => {
    if (highlighter === fn) setCodeHighlighter(null)
  }
}

export const hasCodeHighlighter = () => highlighter !== null

/** Whether an app highlighter is installed, redrawing when one is installed or removed. */
export function useHasCodeHighlighter(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    hasCodeHighlighter,
    () => false,
  )
}

/** A Markdown code block's language and text, from its hast `pre` (rehype-highlight may have split it). */
export function fenceOf(pre: unknown): { lang: string; code: string } | undefined {
  const el = pre as Element | undefined
  const code = el?.children?.find((c): c is Element => c.type === "element" && c.tagName === "code")
  if (!code) return undefined
  const cls: unknown = code.properties?.className
  const list = Array.isArray(cls) ? cls.map(String) : typeof cls === "string" ? cls.split(" ") : []
  const lang = list.find((c) => c.startsWith("language-"))?.slice("language-".length) ?? ""
  let text = ""
  const walk = (n: Element | ElementContent) => {
    if (n.type === "text") text += n.value
    else if (n.type === "element") for (const c of n.children) walk(c)
  }
  walk(code)
  return { lang, code: text.replace(/\n$/, "") }
}

// --- the page's own highlighting (highlight.js via lowlight) ---

const lowlight = createLowlight({
  bash,
  css,
  diff,
  go,
  ini,
  javascript,
  json,
  markdown,
  php,
  python,
  rust,
  sql,
  typescript,
  xml,
  yaml,
})
lowlight.registerAlias({
  bash: ["sh", "shell", "console", "zsh", "shellsession"],
  ini: ["toml"],
  xml: ["html", "svg", "htm"],
  typescript: ["ts", "tsx", "mts", "cts"],
  javascript: ["js", "jsx", "mjs", "cjs"],
  python: ["py"],
  rust: ["rs"],
  yaml: ["yml"],
  markdown: ["md"],
})

/** highlight.js class → token role, as Markdown's highlight.js colours map them (markdown.css). */
const HLJS_ROLE: Record<string, CodeTokenRole> = {
  keyword: "keyword",
  "selector-tag": "keyword",
  tag: "keyword",
  deletion: "keyword",
  string: "string",
  regexp: "string",
  addition: "string",
  "template-tag": "string",
  "template-variable": "string",
  number: "number",
  literal: "number",
  symbol: "number",
  bullet: "number",
  comment: "comment",
  quote: "comment",
  meta: "comment",
  title: "function",
  section: "function",
  name: "function",
  "selector-id": "function",
  "selector-class": "function",
  type: "type",
  built_in: "type",
  attr: "type",
  attribute: "type",
  variable: "type",
  params: "type",
  property: "type",
}

function roleOf(el: Element, outer: CodeTokenRole): CodeTokenRole {
  const cls: unknown = el.properties?.className
  const list = Array.isArray(cls) ? cls.map(String) : typeof cls === "string" ? cls.split(" ") : []
  for (const c of list) {
    const role = HLJS_ROLE[c.replace(/^hljs-/, "")]
    if (role) return role
  }
  return outer
}

/** Lines of tokens from a highlighted tree, splitting text at line ends. */
export function hastToLines(root: Root | Element): CodeTokenLines {
  const lines: CodeTokenLines = [[]]
  const push = (text: string, role: CodeTokenRole) => {
    const parts = text.split("\n")
    parts.forEach((part, i) => {
      if (i > 0) lines.push([])
      if (!part) return
      const line = lines[lines.length - 1] as CodeToken[]
      const last = line[line.length - 1]
      if (last && (last.role ?? "plain") === role) last.text += part
      else line.push(role === "plain" ? { text: part } : { text: part, role })
    })
  }
  const walk = (nodes: readonly (ElementContent | Root["children"][number])[], role: CodeTokenRole) => {
    for (const n of nodes) {
      if (n.type === "text") push(n.value, role)
      else if (n.type === "element") walk(n.children, roleOf(n, role))
    }
  }
  walk(root.children, "plain")
  return lines
}

/** The language lowlight knows a name by, or undefined. */
export function knownLanguage(lang: string): string | undefined {
  const l = lang.trim().toLowerCase()
  return l && lowlight.registered(l) ? l : undefined
}

/** Plain lines, one token each: what is drawn when nothing can highlight the language. */
export const plainLines = (code: string): CodeTokenLines => code.split("\n").map((l) => (l ? [{ text: l }] : []))

/** Highlights in the page, synchronously. Never throws: an unknown language is plain text. */
export function highlightLocally(code: string, lang: string): CodeTokenLines {
  const known = knownLanguage(lang)
  if (!known) return plainLines(code)
  try {
    return hastToLines(lowlight.highlight(known, code))
  } catch {
    return plainLines(code)
  }
}

// --- the app's highlighter, batched and cached ---

/** Blocks longer than this are not sent to the app's highlighter (they are highlighted locally). */
export const MAX_REMOTE_CHARS = 64 * 1024
const CACHE_LIMIT = 300

const cache = new Map<string, Promise<CodeTokenLines | null>>()
const keyOf = (code: string, lang: string) => `${lang}\u0000${code}`

let pending: { req: HighlightRequest; resolve: (v: CodeTokenLines | null) => void }[] = []
let scheduled = false

function flush() {
  scheduled = false
  const batch = pending
  pending = []
  const fn = highlighter
  if (!fn || !batch.length) {
    for (const p of batch) p.resolve(null)
    return
  }
  fn(batch.map((p) => p.req)).then(
    (out) => {
      batch.forEach((p, i) => {
        const lines = Array.isArray(out) ? out[i] : null
        p.resolve(Array.isArray(lines) ? lines : null)
      })
    },
    () => {
      for (const p of batch) p.resolve(null)
    },
  )
}

/**
 * The app highlighter's answer for one block, or null (none installed, too long, failed, no
 * answer). Blocks asked for in the same tick go in one batch; answers are cached by content.
 */
export function highlightRemote(code: string, lang: string): Promise<CodeTokenLines | null> {
  if (!highlighter || !code || code.length > MAX_REMOTE_CHARS) return Promise.resolve(null)
  const key = keyOf(code, lang)
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const p = new Promise<CodeTokenLines | null>((resolve) => {
    pending.push({ req: { code, lang }, resolve })
    if (!scheduled) {
      scheduled = true
      queueMicrotask(flush)
    }
  })
  // A failure is not remembered: the next draw asks again.
  void p.then((v) => {
    if (v === null) cache.delete(key)
  })
  cache.set(key, p)
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
  return p
}

/**
 * A block's tokens for drawing: highlighted in the page at once, then replaced by the app
 * highlighter's answer when it comes. `source` says which is shown.
 */
export function useHighlightedCode(code: string, lang: string): { lines: CodeTokenLines; source: "page" | "app" } {
  const [version, setVersion] = useState(0)
  const [state, setState] = useState(() => ({
    key: keyOf(code, lang),
    lines: highlightLocally(code, lang),
    source: "page" as "page" | "app",
  }))
  useEffect(() => {
    const on = () => setVersion((v) => v + 1)
    listeners.add(on)
    return () => {
      listeners.delete(on)
    }
  }, [])
  useEffect(() => {
    void version
    const key = keyOf(code, lang)
    let live = true
    setState((s) =>
      s.key === key && s.source === "app" ? s : { key, lines: highlightLocally(code, lang), source: "page" },
    )
    void highlightRemote(code, lang).then((lines) => {
      if (live && lines) setState({ key, lines, source: "app" })
    })
    return () => {
      live = false
    }
  }, [code, lang, version])
  const key = keyOf(code, lang)
  const fresh = useMemo(() => (state.key === key ? null : highlightLocally(code, lang)), [state.key, key, code, lang])
  return fresh ? { lines: fresh, source: "page" } : { lines: state.lines, source: state.source }
}
