import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { EvidenceTray, type EvidenceTrayEntry } from "@/components/ui/evidence-tray"
import { EvidencePanel } from "../desk/EvidencePanel"
import type { EvidenceHost, Reading as EvidenceReading } from "../sdk/evidence"
import { useEvidence } from "../sdk/evidenceSession"
import { Section, Specimen } from "./Specimen"

/** Simulated data only: a host whose reading changes, and whose access can be withdrawn or lost. */
const SOURCE = { kind: "gallery.source", id: "gallery/source/alpha", title: "Source alpha" }
const SEEN = "The whole original image is visible to the recipient"

class FixtureSource implements EvidenceHost {
  readonly kind = SOURCE.kind
  round = 0
  access: "ok" | "revoked" | "missing" = "ok"
  read(): EvidenceReading {
    if (this.access === "revoked") return { access: "revoked", reason: "The owner removed your access." }
    if (this.access === "missing") return { access: "missing", reason: "The source returned no reading." }
    const later = this.round > 0
    return {
      access: "available",
      observation: {
        observationId: `${SOURCE.id}@${later ? "b" : "a"}`,
        observedAt: later ? "2026-12-12T14:40:00Z" : "2026-12-12T14:30:00Z",
        label: later ? "Running" : "Restart pending",
        detail: { Marks: later ? ["Pin 1 · footer"] : ["Pin 1 · header"], Revision: later ? "e35c812" : "6bc91d0" },
        disclosures: [SEEN],
      },
    }
  }
}

const noop = () => {}
const tray = (entries: EvidenceTrayEntry[], extra: { meta: string; hint?: string; wording?: boolean }) => (
  <div className="w-96 max-w-full border border-border">
    <EvidenceTray
      meta={extra.meta}
      hint={extra.hint ?? "Select a row, then Stage, or press S on it."}
      status=""
      entries={entries}
      wording={
        extra.wording
          ? {
              value: "Review this observation. Report only.",
              note: "Composed from the staged evidence until you edit it.",
              onChange: noop,
            }
          : undefined
      }
      onRecheck={noop}
      onReview={noop}
      onRemove={noop}
      onKeepOriginal={noop}
      onUseCurrent={noop}
      onOpenReceipt={noop}
    />
  </div>
)

function LiveEvidence() {
  const source = useMemo(() => new FixtureSource(), [])
  const [, bump] = useState(0)
  const session = useEvidence(source)
  const act = (fn: () => void) => () => {
    fn()
    bump((n) => n + 1)
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-3 @3xl:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button size="xs" onClick={() => void session.stage(SOURCE)}>
            Stage source alpha
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={act(() => {
              source.round = 1
            })}
          >
            Advance sample
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={act(() => {
              source.access = "revoked"
            })}
          >
            Revoke access
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={act(() => {
              source.access = "missing"
            })}
          >
            Lose source
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={act(() => {
              source.access = "ok"
            })}
          >
            Restore
          </Button>
        </div>
        <p className="type-label text-muted-foreground">
          Simulated data and actions. Revoke access after opening the review, then record the receipt: the source is
          read again, nothing is recorded, and nothing of the reading is shown.
        </p>
      </div>
      <div className="w-96 max-w-full border border-border">
        <EvidencePanel session={session} empty="Stage the source. Read only: nothing is sent." />
      </div>
    </div>
  )
}

export function EvidenceSpecimens() {
  return (
    <Section
      title="Staged evidence"
      about="The tray for observations a person keeps for a draft. Simulated data and actions: nothing is delivered."
    >
      <Specimen
        id="view-kit/evidence-tray-states"
        label="Empty, staged with a newer reading, and a blocked source"
        wide
      >
        <div className="flex w-full flex-wrap items-start gap-3">
          {tray([], { meta: "Nothing staged yet" })}
          {tray(
            [
              {
                key: "a",
                name: "Source alpha",
                badge: { label: "Newer reading", tone: "warning" },
                summary: "Draft carries: Restart pending · observed 14:30 UTC",
                fields: [
                  { id: "Marks", label: "Marks", value: ["Pin 1 · header"] },
                  { id: "Revision", label: "Revision", value: "6bc91d0" },
                ],
                disclosures: [SEEN],
                newer: {
                  heading: "Newer observation · 14:40 UTC: Running",
                  changes: ["Restart pending → Running", "Observed 14:30 UTC → 14:40 UTC"],
                },
                choice: { usingOriginal: true, usingCurrent: false },
              },
            ],
            { meta: "1 staged", wording: true },
          )}
          {tray(
            [
              {
                key: "b",
                name: "Source beta",
                blocked: {
                  access: "revoked",
                  why: "Access was withdrawn. The owner removed your access. Its contents are hidden and will not be sent. Your draft and wording are kept.",
                },
              },
              {
                key: "c",
                name: "Source gamma",
                blocked: {
                  access: "missing",
                  why: "The source holds no reading for this (it may come back). Its contents are hidden and will not be sent. Your draft and wording are kept.",
                },
              },
            ],
            { meta: "2 staged", wording: true },
          )}
        </div>
      </Specimen>
      <Specimen
        id="view-kit/evidence-tray-live"
        label="Interactive: stage, compare, review and record a simulated receipt"
        wide
      >
        <LiveEvidence />
      </Specimen>
    </Section>
  )
}
