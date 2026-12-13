/**
 * Staged evidence: the page SDK's small, host-neutral model for keeping one observation of an object
 * in a draft while the source goes on changing. PROPOSAL, local branch: not released, not in a
 * published SDK.
 *
 * A user stages one observation of an object (a host reading, an annotated capture) into a working
 * draft. The staged observation never changes underneath them: a newer reading is shown beside it,
 * and the draft keeps the original until they choose "Use current". Hosts own access and
 * projection; this file only decides what staging, comparing, refreshing, removing and the
 * simulated receipt mean. It is pure: no DOM, no network, no React.
 *
 * Access is never trusted from cache at the moment of sending: send() needs a fresh reading for
 * every staged entry and records nothing when any of them is missing or revoked. While an entry has
 * a gap, none of its observation (label, fields, disclosures, selection names) is shown, announced
 * or composed into wording.
 *
 * A receipt here is a simulation: it records what would have been sent and delivers nothing. Giving
 * it a real destination is a host decision outside this model.
 */

/** Safe, host-projected fields shown to the user and carried in a receipt. Only what was chosen. */
export type Detail = Readonly<Record<string, string | readonly string[]>>

/** What an object is. Structurally the useful part of the SDK's ObjectRef. */
export interface EvidenceRef {
  kind: string
  id: string
  title?: string
}

/** One host reading. observationId is issued by the host and is stable for that reading. */
export interface Observation {
  observationId: string
  /** ISO 8601, UTC. */
  observedAt: string
  /** One line a person can read on its own. */
  label: string
  detail?: Detail
  /**
   * What else the recipient will be able to see that the chosen detail does not say, one plain
   * sentence each (for example "Entire original image is visible to the recipient"). Kept apart
   * from `detail` so a disclosure is never mistaken for, or merged into, what the user chose.
   */
  disclosures?: readonly string[]
}

/** The result of asking the host for the current reading. A gap is explained, never zeroed. */
export type Reading =
  | { access: "available"; observation: Observation }
  | { access: "missing" | "revoked"; reason: string }

/** Host-owned: authorize, read and project. Nothing else about a host crosses the boundary. */
export interface EvidenceHost {
  kind: string
  read(ref: EvidenceRef, selection?: readonly string[]): Reading | Promise<Reading>
}

export interface StagedEntry {
  key: string
  ref: EvidenceRef
  /** Host identities the observation covers (for example mark ids). Passed back to read. */
  selection?: readonly string[]
  /** What the user staged. Never rewritten; the comparison baseline. */
  staged: Observation
  /** What the working draft carries now: staged until the user chooses Use current. */
  draft: Observation
  /** The newest reading the host returned. */
  latest: Reading
}

/** An independent, frozen record of what a simulated send carried. */
export interface Receipt {
  id: number
  simulated: true
  text: string
  items: readonly { ref: EvidenceRef; observation: Observation }[]
}

export interface EvidenceState {
  entries: readonly StagedEntry[]
  /** The draft wording. Composed while untouched; the user's own once edited, and then retained. */
  text: string
  edited: boolean
  receipts: readonly Receipt[]
}

/** The result of one operation: next state, a sentence for the live region, and where focus goes. */
export interface Step {
  state: EvidenceState
  say: string
  /** An entry key, "tray" for the tray itself, or absent to leave focus alone. */
  focus?: string
}

export const emptyState = (): EvidenceState => ({ entries: [], text: "", edited: false, receipts: [] })

export const keyOf = (ref: EvidenceRef) => `${ref.kind}:${ref.id}`
const nameOf = (ref: EvidenceRef) => ref.title ?? ref.id

/** "14:30 UTC" from an ISO time; the original text when it does not parse. */
export function clock(iso: string): string {
  const t = new Date(iso)
  return Number.isNaN(t.getTime()) ? iso : `${t.toISOString().slice(11, 16)} UTC`
}

const list = (v: string | readonly string[]) => (typeof v === "string" ? v : v.length ? v.join("; ") : "none")

/** What changed between two observations, as sentences: label, time, then each detail field. */
export function changes(from: Observation, to: Observation): string[] {
  const out: string[] = []
  if (from.label !== to.label) out.push(`${from.label} → ${to.label}`)
  if (from.observedAt !== to.observedAt) out.push(`Observed ${clock(from.observedAt)} → ${clock(to.observedAt)}`)
  const keys = new Set([...Object.keys(from.detail ?? {}), ...Object.keys(to.detail ?? {})])
  for (const k of keys) {
    const a = from.detail?.[k]
    const b = to.detail?.[k]
    if (typeof a !== "string" && typeof b !== "string" && (a || b)) {
      // Two lists: say what left and what arrived, so long items are not run together.
      const before = new Set(a ?? [])
      const after = new Set(b ?? [])
      const left = [...before].filter((x) => !after.has(x))
      const arrived = [...after].filter((x) => !before.has(x))
      if (left.length) out.push(`${k} removed: ${left.join(" | ")}`)
      if (arrived.length) out.push(`${k} added: ${arrived.join(" | ")}`)
      continue
    }
    const before = a === undefined ? "not recorded" : list(a)
    const after = b === undefined ? "not recorded" : list(b)
    if (before !== after) out.push(`${k}: ${before} → ${after}`)
  }
  const da = from.disclosures ?? []
  const db = to.disclosures ?? []
  const lostDisclosures = da.filter((x) => !db.includes(x))
  const newDisclosures = db.filter((x) => !da.includes(x))
  if (lostDisclosures.length) out.push(`Also visible removed: ${lostDisclosures.join(" | ")}`)
  if (newDisclosures.length) out.push(`Also visible added: ${newDisclosures.join(" | ")}`)
  return out
}

/** True when the host holds a reading that is not the one the draft carries. */
export const hasNewer = (e: StagedEntry): boolean =>
  e.latest.access === "available" && e.latest.observation.observationId !== e.draft.observationId

/** Why an entry cannot be sent, or "" when it can. Names the entry only, never its contents. */
export function gap(e: StagedEntry): string {
  return e.latest.access === "available" ? "" : `${nameOf(e.ref)} is ${e.latest.access}.`
}

/**
 * Why a source cannot be read, in words that tell revoked and missing apart: revoked means access
 * was withdrawn; missing means the source holds no such reading (it may come back). The host's own
 * reason follows. Says nothing about the reading itself.
 */
export function explainGap(access: "missing" | "revoked", reason: string): string {
  const kind =
    access === "revoked" ? "Access was withdrawn." : "The source holds no reading for this (it may come back)."
  return `${kind} ${reason} Its contents are hidden and will not be sent. Your draft and wording are kept.`
}

/**
 * What may be shown for an entry whose source cannot be read: its name, the kind of gap and an
 * explanation. Null when the entry is readable.
 */
export function blockedView(e: StagedEntry): { name: string; access: "missing" | "revoked"; why: string } | null {
  if (e.latest.access === "available") return null
  return { name: nameOf(e.ref), access: e.latest.access, why: explainGap(e.latest.access, e.latest.reason) }
}

/**
 * Wording composed from the entries while the user has not written their own. An entry whose
 * source cannot be read is named only: its label and time are never put into composed text.
 */
export function compose(entries: readonly StagedEntry[]): string {
  if (!entries.length) return ""
  const parts = entries.map((e) =>
    e.latest.access === "available"
      ? `${nameOf(e.ref)} (${e.draft.label}, ${clock(e.draft.observedAt)})`
      : `${nameOf(e.ref)} (${e.latest.access}, details hidden)`,
  )
  return `Review ${entries.length === 1 ? "this observation" : `these ${entries.length} observations`}: ${parts.join("; ")}. Report only. Change nothing.`
}

const withEntries = (s: EvidenceState, entries: readonly StagedEntry[]): EvidenceState => ({
  ...s,
  entries,
  text: s.edited ? s.text : compose(entries),
})

const replace = (s: EvidenceState, key: string, next: StagedEntry) =>
  withEntries(
    s,
    s.entries.map((e) => (e.key === key ? next : e)),
  )

/** Stage one reading. The same observation twice is one entry; a later one is shown beside it. */
export function stage(s: EvidenceState, ref: EvidenceRef, reading: Reading, selection?: readonly string[]): Step {
  const key = keyOf(ref)
  const name = nameOf(ref)
  if (reading.access !== "available")
    return { state: s, say: `Not staged. ${name} is ${reading.access}. ${reading.reason}` }
  const o = reading.observation
  const held = s.entries.find((e) => e.key === key)
  if (!held) {
    const entry: StagedEntry = { key, ref, selection, staged: o, draft: o, latest: reading }
    return {
      state: withEntries(s, [...s.entries, entry]),
      say: `Staged ${name}: ${o.label}, observed ${clock(o.observedAt)}. ${s.entries.length + 1} staged.`,
    }
  }
  if (held.staged.observationId === o.observationId) {
    // Same reading as the one staged. If its source had a gap, say it is readable again; the draft is untouched.
    if (held.latest.access !== "available")
      return {
        state: replace(s, key, { ...held, latest: reading }),
        say: `${name} can be read again. Your draft was not changed.`,
      }
    return { state: s, say: `${name} is already staged with this observation. Nothing changed.` }
  }
  if (held.draft.observationId === o.observationId)
    return {
      state: replace(s, key, { ...held, latest: reading }),
      say: `${name} already carries this observation in the draft. Nothing changed.`,
    }
  const shown = held.latest.access === "available" && held.latest.observation.observationId === o.observationId
  return {
    state: shown ? s : replace(s, key, { ...held, latest: reading }),
    say: `${name} is already staged. A newer observation from ${clock(o.observedAt)} is available: ${o.label}. Keep original or Use current.`,
  }
}

/** Record a fresh host reading for an entry. It never touches the staged or draft observation. */
export function observe(s: EvidenceState, key: string, reading: Reading): Step {
  const held = s.entries.find((e) => e.key === key)
  if (!held) return { state: s, say: "That evidence is no longer staged." }
  const next = { ...held, latest: reading }
  const name = nameOf(held.ref)
  if (reading.access !== "available")
    return {
      state: replace(s, key, next),
      say: `${name} is ${reading.access}. Its contents are hidden and it cannot be sent. Your draft and wording are kept.`,
    }
  if (reading.observation.observationId === held.draft.observationId)
    return { state: replace(s, key, next), say: `${name} is unchanged since ${clock(held.draft.observedAt)}.` }
  return {
    state: replace(s, key, next),
    say: `${name} has a newer observation from ${clock(reading.observation.observedAt)}: ${reading.observation.label}.`,
  }
}

/** Refresh only the working draft to the latest reading. The staged baseline and wording stay. */
export function adoptCurrent(s: EvidenceState, key: string): Step {
  const held = s.entries.find((e) => e.key === key)
  if (!held) return { state: s, say: "That evidence is no longer staged." }
  if (held.latest.access !== "available")
    return {
      state: s,
      say: `${nameOf(held.ref)} is ${held.latest.access}. There is no current observation to use.`,
      focus: key,
    }
  const draft = held.latest.observation
  return {
    state: replace(s, key, { ...held, draft }),
    say: `Draft now uses ${nameOf(held.ref)} from ${clock(draft.observedAt)}. The staged observation from ${clock(held.staged.observedAt)} is kept for comparison.`,
    focus: key,
  }
}

/** Put the draft back on the staged observation. */
export function keepOriginal(s: EvidenceState, key: string): Step {
  const held = s.entries.find((e) => e.key === key)
  if (!held) return { state: s, say: "That evidence is no longer staged." }
  return {
    state: replace(s, key, { ...held, draft: held.staged }),
    say: `Draft keeps ${nameOf(held.ref)} from ${clock(held.staged.observedAt)}.`,
    focus: key,
  }
}

/** Remove one entry; focus moves to its neighbour, or to the tray when none is left. */
export function remove(s: EvidenceState, key: string): Step {
  const at = s.entries.findIndex((e) => e.key === key)
  if (at < 0) return { state: s, say: "That evidence is no longer staged." }
  const rest = s.entries.filter((e) => e.key !== key)
  const next = rest[Math.min(at, rest.length - 1)]
  return {
    state: withEntries(s, rest),
    say: `Removed ${nameOf(s.entries[at].ref)}. ${rest.length} staged.${s.edited ? " Your wording is kept." : ""}`,
    focus: next?.key ?? "tray",
  }
}

/** The user's own wording. From here on it is theirs and no refresh rewrites it. */
export const edit = (s: EvidenceState, text: string): EvidenceState => ({ ...s, text, edited: true })

/** What stops a send. Empty means it may be reviewed. */
export function blockers(s: EvidenceState): string[] {
  const out = s.entries.map(gap).filter(Boolean)
  if (!s.entries.length) out.push("Nothing is staged.")
  if (!s.text.trim()) out.push("Write a brief before sending.")
  return out
}

/**
 * The validation text to show now, or "" while showing it would be premature. Nothing is shown for
 * an untouched or empty tray, or for wording the user never touched. It appears once someone tries
 * to review, or after they clear the wording themselves.
 */
export function visibleValidation(s: EvidenceState, attempted: boolean): string {
  if (!s.entries.length) return ""
  const stop = blockers(s)
  if (attempted && stop.length) return stop.join(" ")
  if (s.edited && !s.text.trim()) return "Write a brief before sending."
  return ""
}

const freeze = <T extends object>(v: T): T => Object.freeze(v)

/** Copy only the contract's own fields, so nothing else a host object carries can reach a receipt. */
export function seal(o: Observation): Observation {
  const detail = o.detail
    ? freeze(
        Object.fromEntries(Object.entries(o.detail).map(([k, v]) => [k, typeof v === "string" ? v : freeze([...v])])),
      )
    : undefined
  return freeze({
    observationId: o.observationId,
    observedAt: o.observedAt,
    label: o.label,
    ...(detail ? { detail } : {}),
    ...(o.disclosures?.length ? { disclosures: freeze([...o.disclosures]) } : {}),
  })
}

/** A reading taken at the moment of sending, by entry key. */
export type Fresh = ReadonlyMap<string, Reading>

/**
 * Record a simulated receipt. Nothing is delivered; the receipt is sealed apart from the entries.
 * Access is checked against `fresh`, readings taken now, never against what was cached when the
 * review opened: a source revoked or lost since then blocks the send and records no receipt. The
 * receipt carries each entry's draft observation, never a newer reading swapped in silently.
 */
export function send(s: EvidenceState, fresh: Fresh): Step {
  let state = s
  const unchecked: string[] = []
  for (const e of s.entries) {
    const reading = fresh.get(e.key)
    if (reading) state = observe(state, e.key, reading).state
    else unchecked.push(`${nameOf(e.ref)} was not re-checked.`)
  }
  const stop = [...blockers(state), ...unchecked]
  if (stop.length) return { state, say: `Not sent. ${stop.join(" ")} Nothing was recorded.` }
  const receipt: Receipt = freeze({
    id: state.receipts.length + 1,
    simulated: true as const,
    text: state.text,
    items: freeze(
      state.entries.map((e) =>
        freeze({
          ref: freeze({ kind: e.ref.kind, id: e.ref.id, ...(e.ref.title ? { title: e.ref.title } : {}) }),
          observation: seal(e.draft),
        }),
      ),
    ),
  })
  const newer = state.entries.filter(hasNewer).length
  return {
    state: { entries: [], text: "", edited: false, receipts: [receipt, ...state.receipts] },
    say: `Simulated receipt ${receipt.id} recorded with ${receipt.items.length} observation${receipt.items.length === 1 ? "" : "s"}. Nothing was delivered.${newer ? ` ${newer} had a newer reading; the observation in your draft was recorded.` : ""}`,
    focus: "tray",
  }
}
