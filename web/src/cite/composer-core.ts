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
  /** A chip only once it resolves to a record (a bare ULID), as in a rendered message. */
  verify?: true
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
      ...((s as { verify?: true }).verify ? { verify: true as const } : {}),
    })
  }
  return out
}

/**
 * The references a draft shows as chips: all of them, at their offsets in this text, but for those
 * that wait for their record (verify) and whose key is not among the resolved.
 */
export function shownRefs(refs: readonly ComposerRef[], resolved: ReadonlySet<string>): ComposerRef[] {
  return refs.filter((r) => !r.verify || resolved.has(r.key))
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

/** What each turn keeps as plain text, by the turn's own id (its user item's id). */
const byTurn = new Map<string, ReadonlySet<string>>()
const turnListeners = new Set<() => void>()
const TURN_LIMIT = 2000

/**
 * A sent turn keeps these references (composerRefs keys in its text) as plain text. Give it the
 * turn's id as the send makes it, so no other turn, whatever it says, can take them.
 */
export function keepPlainReferences(turn: string, keys: Iterable<string>): void {
  const set = new Set(keys)
  if (!set.size) return
  byTurn.delete(turn)
  byTurn.set(turn, set)
  if (byTurn.size > TURN_LIMIT) {
    const oldest = byTurn.keys().next().value
    if (oldest !== undefined) byTurn.delete(oldest)
  }
  for (const fn of turnListeners) fn()
}

/** The references a sent turn keeps as plain text. */
export function plainReferencesFor(turn: string): ReadonlySet<string> | undefined {
  return byTurn.get(turn)
}

/** Hears when a turn's choices are kept (for a turn drawn before its send said what it keeps). */
export function subscribePlainReferences(fn: () => void): () => void {
  turnListeners.add(fn)
  return () => turnListeners.delete(fn)
}
