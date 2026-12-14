/**
 * The staged-evidence panel of a view: joins the model and session (../sdk/evidence*) to the
 * registry's EvidenceTray. PROPOSAL, local branch.
 *
 * It owns the small amount of interface state the model does not: whether the review is open, which
 * receipt is open, whether a send is being checked, and whether a review has been attempted (so
 * validation stays quiet until it matters). Everything else, including every wording of what
 * happened, comes from the model.
 */
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  EvidenceReviewDialog,
  type EvidenceReviewRow,
  EvidenceTray,
  type EvidenceTrayEntry,
} from "@/components/ui/evidence-tray"
import {
  blockedView,
  blockers,
  changes,
  clock,
  type EvidenceRef,
  hasNewer,
  type Observation,
  type StagedEntry,
  visibleValidation,
} from "../sdk/evidence"
import type { EvidenceSession } from "../sdk/evidenceSession"

const fieldsOf = (o: Observation) => Object.entries(o.detail ?? {}).map(([k, v]) => ({ id: k, label: k, value: v }))

function trayEntry(e: StagedEntry): EvidenceTrayEntry {
  const name = e.ref.title ?? e.ref.id
  const blocked = blockedView(e)
  // Nothing of the observation crosses into a blocked entry's view.
  if (blocked) return { key: e.key, name, blocked: { access: blocked.access, why: blocked.why } }
  const newer = hasNewer(e)
  const latest = e.latest.access === "available" ? e.latest.observation : null
  const usingOriginal = e.draft.observationId === e.staged.observationId
  return {
    key: e.key,
    name,
    badge: newer ? { label: "Newer reading", tone: "warning" } : { label: "Staged", tone: "neutral" },
    summary:
      `Draft carries: ${e.draft.label} · observed ${clock(e.draft.observedAt)}` +
      (usingOriginal ? "" : ` · staged reading was ${e.staged.label}, ${clock(e.staged.observedAt)}`),
    fields: fieldsOf(e.draft),
    disclosures: e.draft.disclosures,
    newer:
      newer && latest
        ? {
            heading: `Newer observation · ${clock(latest.observedAt)}: ${latest.label}`,
            changes: changes(e.draft, latest),
          }
        : undefined,
    choice:
      (newer || !usingOriginal) && latest
        ? { usingOriginal, usingCurrent: e.draft.observationId === latest.observationId }
        : undefined,
  }
}

function reviewRow(e: StagedEntry): EvidenceReviewRow {
  const name = e.ref.title ?? e.ref.id
  const blocked = blockedView(e)
  if (blocked) return { key: e.key, name, blocked: { access: blocked.access, why: blocked.why } }
  return {
    key: e.key,
    name,
    summary: `${e.draft.label} · observed ${clock(e.draft.observedAt)}`,
    fields: fieldsOf(e.draft),
    disclosures: e.draft.disclosures,
    note: hasNewer(e) ? "A newer reading exists. This send carries the observation in your draft." : undefined,
  }
}

const receiptRow = (item: { ref: EvidenceRef; observation: Observation }): EvidenceReviewRow => ({
  key: `${item.ref.kind}:${item.ref.id}`,
  name: item.ref.title ?? item.ref.id,
  summary: `${item.observation.label} · observed ${clock(item.observation.observedAt)}`,
  fields: fieldsOf(item.observation),
  disclosures: item.observation.disclosures,
})

export function EvidencePanel({ session, empty }: { session: EvidenceSession; empty?: string }) {
  const { state } = session
  const [review, setReview] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  // Validation stays quiet until someone tries to review, or clears the wording themselves.
  const [attempted, setAttempted] = useState(false)
  const seen = useRef(state.receipts.length)
  const stop = state.entries.length ? blockers(state) : []
  const message = visibleValidation(state, attempted)

  // A receipt appears only when send() recorded one: close the review and show it.
  useEffect(() => {
    if (state.receipts.length > seen.current) {
      setReview(false)
      setAttempted(false)
      setOpen(state.receipts[0].id)
    }
    seen.current = state.receipts.length
  }, [state.receipts])
  useEffect(() => {
    if (!state.entries.length) setAttempted(false)
  }, [state.entries.length])

  const opened = state.receipts.find((r) => r.id === open)
  const attemptReview = () => {
    if (stop.length > 0) {
      setAttempted(true)
      if (!state.text.trim()) session.trayRef.current?.querySelector<HTMLElement>('[data-evidence="wording"]')?.focus()
      return
    }
    setReview(true)
  }

  return (
    <EvidenceTray
      ref={session.trayRef}
      meta={state.entries.length ? `${state.entries.length} staged` : "Nothing staged yet"}
      hint={empty ?? "Focus a row and press S, or use its actions menu."}
      status={session.say}
      entries={state.entries.map(trayEntry)}
      wording={{
        value: state.text,
        note: state.edited
          ? "Your wording. Refreshing evidence leaves it alone."
          : "Composed from the staged evidence until you edit it.",
        error: message || undefined,
        onChange: session.setText,
      }}
      receipts={state.receipts.map((r) => ({
        id: r.id,
        label: `Receipt ${r.id} · ${r.items.length} observation${r.items.length === 1 ? "" : "s"} · simulated`,
      }))}
      onRecheck={() => void session.recheck()}
      onReview={attemptReview}
      onRemove={session.remove}
      onKeepOriginal={session.keepOriginal}
      onUseCurrent={session.adoptCurrent}
      onOpenReceipt={setOpen}
    >
      <EvidenceReviewDialog
        open={review}
        onOpenChange={setReview}
        title="Review send"
        description="Simulation only. This records a receipt on this page and delivers nothing."
        alert={stop.length > 0 ? `Not sent. ${stop.join(" ")} Nothing was recorded.` : undefined}
        text={state.text}
        rows={state.entries.map(reviewRow)}
        footnote="Simulation. Only this wording and the listed observations are included. No private notes. Nothing is delivered."
        actions={
          <>
            <Button variant="outline" size="xs" onClick={() => setReview(false)}>
              Back
            </Button>
            <Button
              size="xs"
              disabled={sending || stop.length > 0}
              onClick={async () => {
                setSending(true)
                try {
                  // Reads every source now; a source revoked or lost since this opened blocks it.
                  await session.send()
                } finally {
                  setSending(false)
                }
              }}
            >
              {sending ? "Checking sources…" : "Record simulated receipt"}
            </Button>
          </>
        }
      />
      <EvidenceReviewDialog
        open={!!opened}
        onOpenChange={(v) => !v && setOpen(null)}
        title={opened ? `Receipt ${opened.id}` : "Receipt"}
        description="A sealed record. Later readings never change it."
        text={opened?.text ?? ""}
        rows={(opened?.items ?? []).map(receiptRow)}
        footnote="Simulation. Nothing was delivered. This record keeps the observations exactly as sent and no private notes."
      />
    </EvidenceTray>
  )
}
