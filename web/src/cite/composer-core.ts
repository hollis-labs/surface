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

// ---- what was kept as text, for the message once sent ----

const plainBySent = new Map<string, ReadonlySet<string>>()
const PLAIN_LIMIT = 200

/** Remember which references a sent text keeps as plain text (the owner undid their chips). */
export function rememberPlainReferences(text: string, keys: Iterable<string>): void {
  const set = new Set(keys)
  if (!set.size) return
  plainBySent.delete(text)
  plainBySent.set(text, set)
  while (plainBySent.size > PLAIN_LIMIT) {
    const oldest = plainBySent.keys().next().value
    if (oldest === undefined) break
    plainBySent.delete(oldest)
  }
}

/** The references a sent text keeps as plain text; the text is matched as sent or as shown (trimmed). */
export function plainReferences(text: string): ReadonlySet<string> | undefined {
  return plainBySent.get(text) ?? plainBySent.get(text.trim())
}
