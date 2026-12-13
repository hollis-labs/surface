# Staged evidence

> Proposal, local branch. Not released and not in a published SDK. Everything here is simulated:
> a receipt records what would have been sent and delivers nothing.

A view lets a person keep one **observation** of an object (a host's reading, an annotated capture) in a
draft while the source goes on changing. The observation they chose never changes underneath them. A
newer reading is shown beside it, and they decide whether the draft keeps the original or uses the current
one. Before anything is recorded, every source is read again.

## The pieces

| Piece | Where | What it is |
|---|---|---|
| Model | `web/src/sdk/evidence.ts` | Pure TypeScript: types and the operations (`stage`, `observe`, `adoptCurrent`, `keepOriginal`, `remove`, `edit`, `send`). No DOM, no React, no network. |
| Session | `web/src/sdk/evidenceSession.ts` | `useEvidence(host)` holds the draft and drives the model; `useStageAction(host, session)` offers **Stage as evidence** in the object actions menu. |
| Panel | `web/src/desk/EvidencePanel.tsx` | `EvidencePanel` joins a session to the tray and owns the review, receipt and validation state. |
| Tray | `registry/ui/evidence-tray.tsx` | `EvidenceTray` and `EvidenceReviewDialog`: props and callbacks only, no SDK imports. |

A module imports `@hollis-labs/surface-page/sdk` and installs the `evidence-tray` registry item. It does not
import any other module, and it writes no tray of its own.

## What a host supplies

A **host adapter** is two small things: a projection and a reader.

```ts
interface EvidenceHost {
  kind: string                                   // the object kind its rows carry
  read(ref: EvidenceRef, selection?: readonly string[]): Reading | Promise<Reading>
}
type Reading =
  | { access: "available"; observation: EvidenceObservation }
  | { access: "missing" | "revoked"; reason: string }
interface EvidenceObservation {
  observationId: string      // issued by the host, stable for this exact reading
  observedAt: string         // ISO 8601, UTC
  label: string              // one line a person can read on its own
  detail?: Record<string, string | readonly string[]>   // only what the person chose
  disclosures?: readonly string[]                       // what else the recipient will see
}
```

The host owns access and projection. `read` returns only what may be shown. It is called again at the moment
of sending and when a person stages, and a host that throws counts as a source that cannot be read.

### Disclosures are not detail

`detail` is what the person chose to share: the selected marks, the host's fields. `disclosures` is what
the recipient will see **in addition**, and is drawn under its own heading ("Also visible to the recipient"),
in the tray, in the review and in the receipt. A capture shares the selected marks in `detail` and says in
`disclosures` that the whole original image is visible. The two are never merged, so a person cannot read a
disclosure as a choice they made.

## What the model guarantees

- **Identity and freshness.** A staged entry keeps the observation the person chose (`staged`), the one the
  draft carries (`draft`) and the newest reading the host returned (`latest`). The same `observationId` staged
  twice is one entry. A later one is shown beside it and changes nothing staged. "Use current" refreshes only
  the draft; the staged observation is kept for comparison; the wording is never rewritten.
- **Access is read at submission.** `send(state, fresh)` takes a reading of every entry taken now. A source
  revoked or lost since the review opened blocks the send and records no receipt, with no manual recheck. An
  entry with no fresh reading blocks the send and is not changed.
- **No blocked data leaks.** While an entry's source cannot be read, its observation (label, time, fields,
  disclosures, selection names) is not drawn, announced, labelled or composed into wording. Only its name,
  *revoked* or *missing*, and why. Revoked and missing are worded differently on purpose.
- **Wording.** Composed from the staged entries until the person edits it, then theirs and never rewritten.
  A blocked entry is named in composed wording but its label and time are not.
- **A receipt is sealed.** It is a frozen copy of the draft's observation through an allow-list of the
  contract's own fields (`observationId`, `observedAt`, `label`, `detail`, `disclosures`). Nothing else a host
  object carries can reach it, and a later reading never changes it. A newer reading is never silently
  substituted for the one in the draft.
- **Validation is quiet.** `visibleValidation` shows nothing for an untouched tray, and shows the wording or
  gap message only after a review is attempted or the person clears their own wording.
- **Keyboard and focus.** Stage a row by pressing S on it, from its actions menu, or from a multi-select.
  Every step writes a sentence to the live region. Removing an entry moves focus to its neighbour, then to
  the tray; refreshing keeps focus on the entry; staging leaves focus on the row.

## Writing a consumer

```tsx
const session = useEvidence(host)            // host: your EvidenceHost
useEvidenceStageAction(host, session)        // Stage as evidence in the actions menu
const { staged, blocked } = session.entry(ref)   // for your own rows
…
<EvidencePanel session={session} empty="Select rows, then Stage." />
```

Give each row an `ObjectRef` of the host's `kind` (`id`, `title`, and `meta.selection` for a chosen subset) so
the menu action can stage it. When the host cannot read an object, render its row from the name and reason
only (`explainGap(access, reason)` words it), and do not pass the reading's fields.

## Rollout and compatibility

- **Additive.** New SDK exports (`EvidencePanel`, `useEvidence`, `useEvidenceStageAction`, the types,
  `explainGap`, `formatObservedAt`) and one new registry item. No existing export, item or contract changes.
- **Module pins.** `manifold-modules` v0.3.0 pins Surface v0.32.0, which has none of this. A module can use the
  primitive only after the collection moves to a Surface release that carries it; its `collection.json` then
  lists `evidence-tray` and its closure for the modules that import it, and the module's Go `module.View`
  registration is a separate step. This change does not touch either.
- **Registry closure.** `evidence-tray` depends on `badge`, `button`, `dialog`, `item`, `key-value-strip`,
  `label`, `message`, `section-label`, `sidebar` and `textarea`, plus `lucide-react`.
- **One registration per host kind.** `registerObjectAction` has no window scope. Two windows of one host
  re-register the same action id; the latest wins.
- **Known gap (existing).** The object actions menu's filter field stops key propagation, so Escape and Enter
  do nothing while it has focus; Tab then Enter runs a highlighted action.
- **Not done here.** A real destination for a receipt, durable observation IDs from a real host, retention of
  the underlying evidence, and any live provider. Those are host decisions.
