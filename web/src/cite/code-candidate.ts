/**
 * An id in inline code that names a record only if one is found: a bare ULID, which may as well
 * be a run id or a turn id. remarkCite marks such a span (CITE_ATTR.verify) and keeps the code as
 * its content; the page shows it as a chip once the reference resolves to a record, and as the
 * code it was written as otherwise (not found, an error, nothing to resolve it with, or still
 * being looked up).
 */
import type { RefState } from "./core/index.ts"

/** A whole code span that is a bare ULID: Crockford base32, 26 characters, the first 0 to 7. */
export const OPAQUE_CODE_ID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/

/**
 * The chip a found candidate becomes: labelled and copied as the code span's own text, so what is
 * seen and what a copy gives are the same, byte for byte, as the code it replaces.
 */
export function codeCandidateChip(span: string): { raw: string; label: string } {
  return { raw: span, label: span }
}

/** What a code candidate is drawn as for its reference's state. */
export function codeCandidateView(resolvable: boolean, state: RefState): "chip" | "code" {
  return resolvable && state.status === "found" ? "chip" : "code"
}
