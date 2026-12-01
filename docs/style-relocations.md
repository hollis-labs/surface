# Reviewed legacy style relocation

`style-relocations.json` records the approved, one-time transfer of existing visual
style debt during module ownership extraction. It is not a general style exception
list. The scanner still checks the candidate source **and** proposed baseline
against the comparison base before permitting a baseline update.

The ledger pins a full immutable Git revision. Each transfer has one original
`web/src` TypeScript/JavaScript file and one or more newly created
`modules/<id>/web` files. All splits of one original file belong to the same
transfer. It cannot import debt from registry sources, generated files, a different
module, a historical version of an edited source, or a file already deleted at the
comparison base.

The current extraction uses revision
`5a5dcdcebd565fe4656e33aa937fb9caa430c088`. That revision is immutable once the
ledger lands. New, unrelated revisions cannot be substituted later to grow the
allowance supply.

## Evidence and accounting

A record contains:

- `id`: unique transfer identity.
- `source.path` and `source.sha256`: the original file and its exact UTF-8 Git
  contents, including trailing newlines, at the pinned revision. Those bytes must
  also be the source at the comparison base.
- `source.remainingSha256`: the reviewed current remainder, or `null` if the source
  was removed. Splits can retain generic code in the old file.
- `destinations`: explicit paths and full candidate SHA-256 digests. A destination
  must not already exist at the comparison base.
- Each destination's `allowances`: a table by rule and token, containing explicit
  `[sourceOccurrence, destinationOccurrence]` pairs. Their length is the allowance;
  there is no separate adjustable threshold. Indices are zero-based positions in
  `relocationFindings` output.
- Optional `reclassified`: explicit per-rule/token counts and a constrained reason
  for a legacy occurrence newly detected in the destination context.
- Optional `componentImports`: immutable import/wrapper provenance for an existing
  local wrapper replaced by its registry component import.

The proof scanner uses the same rules as the ordinary scanner. For original
occurrences it applies module classification using the fixed virtual path
`modules/relocation/web/proof.tsx`; this path is never read or written. Registry
wrapper recognition is supplied only after validating the original import,
resolved wrapper path, immutable wrapper digest, and exported function forwarding
`className` to the declared registry component. The destination must import that
same registry component.

Every destination finding must claim an original finding with the same rule,
token and syntax evidence. Evidence preserves literal contents and operators,
registry component identity and JSX attribute/element context. It follows local
constant bindings, including conditional class expressions. Formatting and
comments do not constitute new style; changing a class expression, its binding,
or the target registry component does. Plain data strings cannot become JSX
styles using the same token budget.

A source occurrence and destination occurrence can each be claimed only once.
The source's retained findings must fit its **unclaimed** original inventory.
Thus a move cannot leave its old visual in place, and a three-way split cannot
spend a shared helper's style three times. If extraction duplicates a styled
helper, keep that helper shared or obtain a separate design decision; this
mechanism deliberately does not authorize debt multiplication.

Ordinary transfers debit the original file's committed per-rule/token budget and
credit only proven destination occurrences. There are two reclassification causes:

- `module-path`: `module-font` or `browser-storage` was not detected at the original
  path, but the exact original syntax is detected in a module path.
- `registry-wrapper`: the original local wrapper import hid a `component-restyle`
  finding, and its verified direct registry import exposes it.

A reclassification must equal the proven deficit, must not already have been
detected at the original path, and cannot cover any other rule. It cannot revive
an original allowance already burned by cleanup. DropPad's current storage
allowances are ordinary transfers: the old desk path already classified them.

## Preparing and reviewing a transfer

1. Read the original file at the pinned revision and the proposed destination(s).
   Preserve the existing visuals. Do not generate a broad allowlist or normalize
   away changed expressions.
2. Use `relocationFindings` from `scripts/style-check.mjs` to enumerate the original
   and destination evidence. For an original local wrapper, supply only the
   validated binding described in `componentImports`. Allocate explicit occurrence
   pairs across all split destinations, leaving the remainder unclaimed.
3. Record immutable original and candidate hashes, allowance pairs, and any
   narrowly justified reclassifications. Review both code diffs and this data.
4. Edit **only the affected baseline source/destination entries** to describe the
   reviewed candidate. The transfer does not grant increases to unrelated files,
   rules or tokens. Do not run a blind wholesale `--update`.
5. Run `npm run lint` and `npm run test:style`. To independently reproduce the
   evidence, run:

   ```sh
   node scripts/style-check.mjs --relocation-audit
   ```

   This is read-only and performs the same complete source/baseline validation as
   the normal check. It prints source/destination lines, syntax excerpts and
   evidence hashes for active transfers. It cannot bypass a failed check or mint
   an allowance. The desktop candidate's output is recorded in
   `reports/desktop-style-transfer-evidence.json`.

Changing candidate bytes while a transfer is pending requires refreshing its
reviewed digest. Rehashing alone cannot approve changed styling: occurrence
provenance and source budgets are independently checked. A changed original source
at the comparison base fails closed and needs coordinator review; do not repin or
expand the ledger silently. CI must fetch the pinned Git revision while transfers
are active.

## After landing

A record is active only while its ID is absent from the comparison base's ledger.
Landed records remain immutable audit history, including their origin revision.
Their credits are **not replayed**, and their historical source/destination hashes
are no longer applied to the current files. Ordinary no-growth and baseline
cleanup behavior resumes. Removing a style burns its allowance; replaying a ledger
record cannot restore it. Editing or deleting landed records fails closed.

The mechanism verifies scanner-recognized style provenance, not arbitrary program
or rendered equivalence. The full candidate digests, source diff review, registry
checks and browser evidence complement it. Existing scanner coverage has not been
relaxed or turned into a shared debt pool.

Inline-style-value transfers are deliberately unsupported and fail closed. A
property's syntax alone cannot prove its enclosing JSX target, including uses
through local style-object bindings. No desktop ledger entry needs this credit.
Class-based split support does not imply inline-style transfer support; inspect
actual source findings before preparing another extraction.
