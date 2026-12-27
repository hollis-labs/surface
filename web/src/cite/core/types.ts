// Reference registry contracts.
//
// Pure TypeScript, no React and no network: the detector turns text into
// segments, the registry holds the kinds, the resolver client fetches the
// entities behind references. The page (../index.ts) renders.

import type { RefFamily } from "./family.ts"

/** Dotted lowercase id, e.g. `torque.task`, `tesseract.key`, `forge.pr`. */
export type RefKindId = string

export type RefMeta = Readonly<Record<string, string | number>>

/** A candidate match a kind found in the text, as offsets into that exact string. */
export interface RefHit {
  start: number
  /** Exclusive. */
  end: number
  /** Stable identity of the referenced thing: what resolvers and caches are keyed by. */
  canonical: string
  meta?: RefMeta
}

/** Where activating a reference goes. `copy` is for things with no destination (a file path). */
export type OpenTarget =
  | { type: "route"; to: string }
  | { type: "external"; href: string }
  | { type: "copy"; text: string }
  | { type: "none" }

export interface RefIdentity {
  kind: RefKindId
  canonical: string
  meta?: RefMeta
}

export interface RefKind {
  id: RefKindId
  /** Human name for legends and settings ("Torque task"). */
  label: string
  /** Icon token the renderer maps to a glyph. A string, so this module stays UI-free. */
  icon: string
  /** The kind's colour family (family.ts). Absent: placed by its id. */
  family?: RefFamily
  /**
   * Overlap tie-break: the higher priority wins a contested span; equal
   * priority falls back to the longer match, then the earlier one. Built-ins
   * use 40 (path) to 100 (url); see builtin.ts.
   */
  priority: number
  /**
   * Find candidates. Must be pure and linear in the text (no nested
   * quantifiers), may over-report (the detector resolves overlaps and code
   * spans), and must not throw on any input.
   */
  scan(text: string): RefHit[]
  /** Parse the decoded service and ID of a tach: link. Absent: this kind owns no tach links. */
  parseTach?(service: string, id: string): string | null
  /** Short text for the inline chip. Defaults to the matched text. */
  chipLabel?(ref: RefIdentity, raw: string): string
  open(ref: RefIdentity): OpenTarget
  /** Label for the open action when the target is a route. Defaults to "Open page". */
  openLabel?: string
  /**
   * `hover` holds the lookup until the chip is hovered, focused or opened, for kinds
   * whose read is not free (operator-gated or one request per id). Default: on mount.
   */
  resolveOn?: "hover"
}

export type Segment =
  | { type: "text"; text: string; start: number; end: number }
  | {
      type: "ref"
      kind: RefKindId
      canonical: string
      /** The matched source text, exactly as written. */
      raw: string
      start: number
      end: number
      meta?: RefMeta
    }

export type RefSegment = Extract<Segment, { type: "ref" }>

// ---------- resolution ----------

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger"

/** What a resolver knows about a reference: the data a hovercard or chip needs, in a UI-neutral shape. */
export interface RefEntity {
  title: string
  subtitle?: string
  description?: string
  status?: { label: string; tone: StatusTone }
  fields?: { label: string; value: string; mono?: boolean }[]
  /** ISO timestamp of the thing's last change, for "updated 3m ago". */
  updatedAt?: string
  /** What the inline chip says once resolved, untruncated: "Handoff: Approval execution". Defaults to the matched text. */
  chipLabel?: string
  /** Where the thing lives outside the app. */
  url?: string
  /** Where its original bytes are, for a file (module.RefEntity.Download). */
  download?: string
  /** What opening it does in the app: a command and its arguments. Absent: the record window. */
  open?: { command: string; args?: Record<string, unknown> }
  /**
   * Set when the thing is known by name but cannot be shown here, and why. Not "not found":
   * the resolver client turns such an answer into the `unavailable` state.
   */
  unavailable?: RefUnavailable
  /** A bounded look at the thing itself: a few lines (the cited ones marked) or an image. */
  preview?: RefPreview
}

/** module.RefPreview: text lines from `start`, the cited lines marked, or an image. */
export interface RefPreview {
  kind: "text" | "image" | (string & {})
  lines?: string[]
  start?: number
  /** Lines in the whole file; absent when not known. */
  total?: number
  /** There is more text than `lines`. */
  truncated?: boolean
  markStart?: number
  markEnd?: number
  image?: string
  full?: string
  width?: number
  height?: number
  /** When it was read (ISO), for how fresh it is. */
  readAt?: string
}

/**
 * Why a reference cannot be shown (module.RefUnavailable on the server). Missing is not one:
 * that is `not-found`.
 * - `unsupported`: a form of the kind this app does not preview.
 * - `outside`: outside every place or root the app may read.
 * - `refused`: deliberately not read (it looks like a credential).
 * - `unreadable`: there, but the app may not read it.
 * - `unreachable`: the machine or service that holds it did not answer; retried.
 */
export type RefUnavailableReason = "unsupported" | "outside" | "refused" | "unreadable" | "unreachable"

export interface RefUnavailable {
  reason: RefUnavailableReason | (string & {})
  message?: string
}

export type ResolveOutcome = { status: "found"; entity: RefEntity } | { status: "not-found" }

export interface ResolveContext {
  signal: AbortSignal
}

/**
 * Backend seam for one kind. One call resolves a batch; a canonical missing
 * from the result counts as not-found; a thrown error marks the whole batch
 * as failed (retryable).
 */
export interface KindResolver {
  resolveMany(canonicals: string[], ctx: ResolveContext): Promise<Record<string, ResolveOutcome | undefined>>
}

export type RefState =
  | { status: "idle" }
  | { status: "loading"; stale?: RefEntity }
  | { status: "found"; entity: RefEntity; fetchedAt: number }
  | { status: "not-found"; fetchedAt: number }
  /** Known by name, not shown: the entity says what is known (title, fields) and why. */
  | { status: "unavailable"; entity: RefEntity; reason: string; message?: string; fetchedAt: number }
  | { status: "error"; message: string; fetchedAt: number; stale?: RefEntity }
  /** No resolver registered for this kind: detection and linking only. */
  | { status: "unsupported" }

export type RefCardPhase = "loading" | "ready" | "not-found" | "error" | "unresolved" | "unavailable"

/** Everything a hovercard renders, derived from a RefState. */
export interface PreviewCard {
  kind: RefKindId
  kindLabel: string
  icon: string
  canonical: string
  phase: RefCardPhase
  title: string
  subtitle?: string
  description?: string
  status?: RefEntity["status"]
  fields: NonNullable<RefEntity["fields"]>
  updatedAt?: string
  error?: string
  /** Why it cannot be shown, when phase is `unavailable`. */
  unavailable?: RefUnavailable
  open: OpenTarget
  openLabel?: string
}
