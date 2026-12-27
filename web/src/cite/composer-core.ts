// The pure part of composer chips (composer.ts): the references in a text with their keys, and
// which references a sent text keeps as plain text. No React, no page store: tested in Node.
import { familyOf, type RefFamily, type Segment } from "./core/index.ts"

export interface ComposerRef {
  /** Stable while the text around it changes: its kind, its text as written and which of its kind it is. */
  key: string
  start: number
  end: number
  kind: string
  canonical: string
  raw: string
  family: RefFamily
}

export type Detect = (text: string) => Segment[]

/** The references in a text, each with its key. `family` gives a kind's family (familyOf by default). */
export function composerRefs(
  text: string,
  find: Detect,
  family: (kind: string) => RefFamily = (kind) => familyOf(kind),
): ComposerRef[] {
  const seen = new Map<string, number>()
  const out: ComposerRef[] = []
  for (const s of find(text)) {
    if (s.type !== "ref") continue
    const id = `${s.kind}\u0000${s.raw}`
    const n = seen.get(id) ?? 0
    seen.set(id, n + 1)
    out.push({
      key: `${id}\u0000${n}`,
      start: s.start,
      end: s.end,
      kind: s.kind,
      canonical: s.canonical,
      raw: s.raw,
      family: family(s.kind),
    })
  }
  return out
}

// ---- where references kept as text are, while the text changes ----

/** A stretch of the composer's text, [start, end). */
export interface Span {
  start: number
  end: number
}

/** One edit: prev's [start, end) replaced by text. */
export interface Edit {
  start: number
  end: number
  text: string
}

/** Where prev and next differ: the stretch of prev replaced and its length in next. */
function changeOf(prev: string, next: string, hint?: Edit): { start: number; end: number; delta: number } {
  if (hint && hint.start <= hint.end && hint.end <= prev.length) {
    // The edit the page knows of (a paste, a key), when it is what happened.
    if (next === prev.slice(0, hint.start) + hint.text + prev.slice(hint.end))
      return { start: hint.start, end: hint.end, delta: hint.text.length - (hint.end - hint.start) }
  }
  let p = 0
  const most = Math.min(prev.length, next.length)
  while (p < most && prev[p] === next[p]) p++
  let s = 0
  while (s < most - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s++
  return { start: p, end: prev.length - s, delta: next.length - prev.length }
}

/**
 * Spans of prev, where they are in next: moved past an edit before them, dropped when the edit
 * touches them. `hint` says what the edit was, where the text alone cannot (pasting the same
 * reference again just before it).
 */
export function shiftSpans(prev: string, next: string, spans: readonly Span[], hint?: Edit): Span[] {
  if (prev === next) return [...spans]
  const c = changeOf(prev, next, hint)
  const out: Span[] = []
  for (const r of spans) {
    if (r.end <= c.start) out.push(r)
    else if (r.start >= c.end) out.push({ start: r.start + c.delta, end: r.end + c.delta })
  }
  return out
}

/** What a paste put in the text, once it is there: [start, end) of next, or undefined if it is not. */
export function pastedSpan(prev: string, next: string, at: Edit): Span | undefined {
  // A textarea keeps line ends as LF.
  const text = at.text.replace(/\r\n?/g, "\n")
  if (next !== prev.slice(0, at.start) + text + prev.slice(at.end)) return undefined
  return { start: at.start, end: at.start + text.length }
}

/** The keys, in the text that is sent, of the references at these spans of the draft. */
export function keysAt(draft: string, sent: string, spans: readonly Span[], refs: readonly ComposerRef[]): string[] {
  // What is sent starts with the draft, trimmed (the base composer); spans move by what the trim took.
  const lead = draft.length - draft.trimStart().length
  if (!spans.length || !sent.startsWith(draft.trim())) return []
  const out: string[] = []
  for (const s of spans) {
    const r = refs.find((x) => x.start === s.start - lead && x.end === s.end - lead)
    if (r) out.push(r.key)
  }
  return out
}

// ---- what was kept as text, for each sent turn ----

/** Choices made for a text about to be sent, until a turn of that text takes them. */
const pending: { text: string; keys: ReadonlySet<string> }[] = []
/** What each turn took (null: nothing), so a turn keeps its own however many say the same. */
const byTurn = new Map<string, ReadonlySet<string> | null>()
const PENDING_LIMIT = 50
const TURN_LIMIT = 2000

/**
 * About to send a text with these references (composerRefs keys) kept as plain text: the next
 * turn of that text to be drawn takes them, and only it. `withdraw` when the send did not happen.
 */
export function rememberPlainReferences(text: string, keys: Iterable<string>): { withdraw: () => void } {
  const entry = { text, keys: new Set(keys) as ReadonlySet<string> }
  if (!entry.keys.size) return { withdraw: () => {} }
  pending.push(entry)
  if (pending.length > PENDING_LIMIT) pending.shift()
  return {
    withdraw: () => {
      const i = pending.indexOf(entry)
      if (i >= 0) pending.splice(i, 1)
    },
  }
}

/**
 * The references a sent turn keeps as plain text. A turn drawn for the first time takes the
 * oldest choices waiting for its text (as sent, or as shown trimmed); after that it keeps them.
 */
export function plainReferencesFor(turn: string, text: string): ReadonlySet<string> | undefined {
  const had = byTurn.get(turn)
  if (had !== undefined) return had ?? undefined
  // A turn whose text has not come yet takes nothing for now.
  if (!text) return undefined
  const i = pending.findIndex((p) => p.text === text || p.text.trim() === text || p.text === text.trim())
  const keys = i < 0 ? null : (pending.splice(i, 1)[0]?.keys ?? null)
  byTurn.set(turn, keys)
  if (byTurn.size > TURN_LIMIT) {
    const oldest = byTurn.keys().next().value
    if (oldest !== undefined) byTurn.delete(oldest)
  }
  return keys ?? undefined
}
