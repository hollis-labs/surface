/**
 * The React side of staged evidence (./evidence.ts): one hook that holds the draft and drives the
 * model, and one that offers "Stage as evidence" in the object actions menu. PROPOSAL, local branch.
 *
 * Every operation also produces a sentence for the live region, and a focus target. A host reads
 * through `EvidenceHost.read`; this file never learns anything about a host except what it returns.
 */
import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import {
  adoptCurrent,
  blockedView,
  type EvidenceHost,
  type EvidenceRef,
  type EvidenceState,
  edit,
  emptyState,
  keepOriginal,
  keyOf,
  observe,
  type Reading,
  remove,
  type Step,
  send,
  stage,
} from "./evidence"
import { type ObjectRef, registerObjectAction } from "./objectActions"

interface Snapshot {
  state: EvidenceState
  say: string
  focus?: string
  n: number
}

/** What a host row or header needs to know about itself, without reading entries or observations. */
export interface EvidenceEntryInfo {
  /** The object is staged. */
  staged: boolean
  /** Its source cannot be read now: only why may be shown. */
  blocked: { access: "missing" | "revoked"; why: string } | null
}

export interface EvidenceSession {
  state: EvidenceState
  say: string
  focus?: string
  /** Stage the current reading of ref. Reads again at the moment of the call. Resolves to what it said. */
  stage(ref: EvidenceRef, selection?: readonly string[]): Promise<string>
  /** Re-read every staged source. Changes only what the tray knows as "latest". */
  recheck(): Promise<void>
  adoptCurrent(key: string): void
  keepOriginal(key: string): void
  remove(key: string): void
  setText(text: string): void
  /** Reads every staged source now, then records a simulated receipt only if all are readable. */
  send(): Promise<void>
  /** Say something in the status line (for host-side selection changes). */
  announce(text: string): void
  /** Staged and blocked state of one object, for a host's own rows. */
  entry(ref: EvidenceRef): EvidenceEntryInfo
  trayRef: RefObject<HTMLElement | null>
}

/** A host that throws is a source that cannot be read: never a reason to trust the cache. */
async function readNow(host: EvidenceHost, ref: EvidenceRef, selection?: readonly string[]): Promise<Reading> {
  try {
    return await host.read(ref, selection)
  } catch {
    return { access: "missing", reason: "The source could not be read." }
  }
}

export function useEvidence(host: EvidenceHost): EvidenceSession {
  const [snap, setSnap] = useState<Snapshot>({ state: emptyState(), say: "", n: 0 })
  const live = useRef(snap)
  live.current = snap
  const trayRef = useRef<HTMLElement | null>(null)

  const apply = useCallback((fn: (s: EvidenceState) => Step) => {
    setSnap((p) => {
      const step = fn(p.state)
      return { state: step.state, say: step.say, focus: step.focus, n: p.n + 1 }
    })
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: n changes on every step, so the same target is focused again
  useEffect(() => {
    if (!snap.focus) return
    const root = trayRef.current
    if (!root) return
    const target =
      snap.focus === "tray"
        ? root.querySelector<HTMLElement>('[data-evidence="heading"]')
        : [...root.querySelectorAll<HTMLElement>("[data-evidence-key]")].find(
            (el) => el.dataset.evidenceKey === snap.focus,
          )
    target?.focus()
  }, [snap.n, snap.focus])

  return {
    state: snap.state,
    say: snap.say,
    focus: snap.focus,
    trayRef,
    async stage(ref, selection) {
      const reading = await readNow(host, ref, selection)
      const said = stage(live.current.state, ref, reading, selection).say
      apply((s) => stage(s, ref, reading, selection))
      return said
    },
    async recheck() {
      const entries = live.current.state.entries
      const readings = await Promise.all(
        entries.map(async (e) => [e.key, await readNow(host, e.ref, e.selection)] as const),
      )
      apply((s) => {
        let state = s
        const said: string[] = []
        for (const [key, reading] of readings) {
          const step = observe(state, key, reading)
          state = step.state
          said.push(step.say)
        }
        return { state, say: said.join(" ") || "Nothing is staged to recheck." }
      })
    },
    adoptCurrent: (key) => apply((s) => adoptCurrent(s, key)),
    keepOriginal: (key) => apply((s) => keepOriginal(s, key)),
    remove: (key) => apply((s) => remove(s, key)),
    setText: (text) => setSnap((p) => ({ ...p, state: edit(p.state, text), say: "", focus: undefined })),
    async send() {
      const entries = live.current.state.entries
      const pairs = await Promise.all(
        entries.map(async (e) => [e.key, await readNow(host, e.ref, e.selection)] as const),
      )
      apply((s) => send(s, new Map(pairs)))
    },
    announce: (text) => setSnap((p) => ({ ...p, say: text, focus: undefined, n: p.n + 1 })),
    entry(ref) {
      const held = snap.state.entries.find((e) => e.key === keyOf(ref))
      return { staged: !!held, blocked: held ? blockedView(held) : null }
    },
  }
}

/**
 * Offer "Stage as evidence" in the object actions menu for one host kind. The action reads the host
 * when it runs, so a source that disappeared while the menu was open is explained, not staged.
 * One registration per host kind: a second window of the same host replaces the first.
 */
export function useStageAction(host: EvidenceHost, session: Pick<EvidenceSession, "stage">) {
  const stageRef = useRef(session.stage)
  stageRef.current = session.stage
  useEffect(
    () =>
      registerObjectAction({
        id: `evidence.stage.${host.kind}`,
        label: "Stage as evidence",
        icon: "layers",
        group: "custom",
        order: 5,
        quick: true,
        shortcut: "S",
        when: (obj: ObjectRef) => obj.kind === host.kind,
        run: async (obj, ctx) => {
          const selection = Array.isArray(obj.meta?.selection) ? (obj.meta.selection as string[]) : undefined
          const said = await stageRef.current({ kind: obj.kind, id: obj.id, title: obj.title }, selection)
          ctx.notify(`${said} Nothing was sent.`)
        },
      }),
    [host.kind],
  )
}
