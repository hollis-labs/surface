import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { ObjectActionToastHost } from "../desk/ObjectActionsMenu"
import {
  type ObjectActionDef,
  type ObjectRef,
  registerObjectAction,
  registerSendTargets,
  type SendTarget,
} from "../sdk/objectActions"
import { RadialActions, type RadialReceipt } from "../sdk/radial"
import { Specimen } from "./Specimen"
import { SelectionDemo } from "./selection"

// Fixture only: the synthetic "manifold-context-v1" selection. Nothing here is real data.
const ITEM: ObjectRef = {
  kind: "gallery.item",
  id: "fixture:item-A",
  title: "Alpha",
  url: "https://example.invalid/alpha",
}

const FOUR = ["gallery.radial.open", "gallery.radial.send", "gallery.radial.copy", "gallery.radial.pin"]
const EIGHT = [...FOUR, "gallery.radial.note", "gallery.radial.flag", "gallery.radial.share", "gallery.radial.archive"]

/** The actions an app would register once; the wheel, the menu and a nearby chooser all read them. */
function useFixtureActions(opts: { review: boolean; pin: boolean }, say: (m: string) => void) {
  useEffect(() => {
    const leaf = (id: string, label: string, icon: string, order: number): ObjectActionDef => ({
      id: `gallery.radial.${id}`,
      label,
      icon,
      order,
      run: (o) => say(`${label}: ${o.title}`),
    })
    const defs: ObjectActionDef[] = [
      leaf("open", "Open", "external-link", 1),
      {
        id: "gallery.radial.send",
        label: "Send to…",
        icon: "send",
        order: 2,
        children: [
          { id: "pad", label: "Drop Pad", icon: "inbox", run: (o) => say(`Sent ${o.title} to Drop Pad`) },
          {
            id: "review",
            label: "Review",
            icon: "clipboard-check",
            when: () => opts.review,
            run: (o) => say(`Sent ${o.title} to Review`),
          },
        ],
      },
      leaf("copy", "Copy link", "link", 3),
      ...(opts.pin ? [leaf("pin", "Pin", "pin", 4)] : []),
      leaf("note", "Add note", "message-square-quote", 5),
      leaf("flag", "Flag", "flag", 6),
      leaf("share", "Share", "share-2", 7),
      leaf("archive", "Archive", "archive", 8),
    ]
    const off = defs.map((d) => registerObjectAction(d))
    return () => {
      for (const f of off) f()
    }
  }, [opts.review, opts.pin, say])
}

/** The radial presentation of an object's registered actions, four and eight places. */
export function RadialSpecimens() {
  const [review, setReview] = useState(true)
  const [pin, setPin] = useState(true)
  const [said, setSaid] = useState("Nothing chosen yet.")
  const [runs, setRuns] = useState(0)
  const [receipt, setReceipt] = useState<RadialReceipt>()
  const say = useCallback((message: string) => {
    setSaid(message)
    setRuns((n) => n + 1)
  }, [])
  useFixtureActions({ review, pin }, say)
  const receiptText = receipt
    ? `Receipt: ${receipt.actionId}${receipt.childId ? ` › ${receipt.childId}` : ""}, place ${receipt.slot + 1}, ${receipt.via}`
    : "No receipt yet."
  return (
    <>
      <Specimen id="display/radial-actions" label="Choose an action on a wheel of four places" wide>
        <div className="flex flex-wrap items-center gap-3">
          <RadialActions obj={ITEM} label="Actions" layout={FOUR} count={4} onReceipt={setReceipt} />
          <Button size="sm" variant="outline" onClick={() => setReview(!review)}>
            {review ? "Disable Review" : "Enable Review"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setPin(!pin)}>
            {pin ? "Withdraw Pin" : "Restore Pin"}
          </Button>
        </div>
        <Text as="p" role="status" tone="muted">
          {said} (ran {runs} {runs === 1 ? "time" : "times"})
        </Text>
        <Text as="p" tone="muted">
          {receiptText}
        </Text>
      </Specimen>
      <Specimen id="display/radial-actions-eight" label="The same actions on a wheel of eight places" wide>
        <RadialActions obj={ITEM} label="Actions (8)" layout={EIGHT} count={8} onReceipt={setReceipt} />
      </Specimen>
    </>
  )
}

// ---- The real Send to… and slow work on the wheel ---------------------------------------------------------
// Fixture only. The object, the targets and the slow action are synthetic; Send to… is the built-in action with
// its real confirmation (ObjectActionToastHost draws it), so Cancel, a refusal and a send are the real ones.
const RUN_ITEM: ObjectRef = { kind: "gallery.item", id: "fixture:item-run", title: "Run fixture" }
const forRunItem = (o: ObjectRef) => o.id === RUN_ITEM.id
const RUN_LAYOUT = ["builtin.send-to-target", "gallery.radial-run.slow", "gallery.radial-run.open", null]

type Slow = { resolve: () => void; reject: (e: Error) => void }

/** Send to… (confirmed, cancelled, refused) and a slow action, on a wheel: the receipt, the places of a
 * submenu while targets come and go, and a run that ends after the wheel was closed and opened again. */
export function RadialRunSpecimen() {
  const [withA, setWithA] = useState(true)
  const [reversed, setReversed] = useState(false)
  const [receipts, setReceipts] = useState(0)
  const [cancels, setCancels] = useState(0)
  const [sent, setSent] = useState<string[]>([])
  const [slowState, setSlowState] = useState("idle")
  const slow = useRef<Slow | null>(null)
  // Two providers that both offer id "inbox", registered once and never withdrawn; only their
  // eligibility changes. `only` hides the other targets so the submenu holds just these two.
  const [inbox, setInbox] = useState({ only: false, a: true, b: false })
  const inboxNow = useRef(inbox)
  inboxNow.current = inbox

  useEffect(() => {
    const inboxTarget = (label: string): SendTarget => ({
      id: "inbox",
      label,
      send: async () => setSent((list) => [...list, label]),
    })
    const a = inboxTarget("Inbox A")
    const b = inboxTarget("Inbox B")
    const offA = registerSendTargets((o) => (forRunItem(o) && inboxNow.current.only && inboxNow.current.a ? [a] : []))
    const offB = registerSendTargets((o) => (forRunItem(o) && inboxNow.current.only && inboxNow.current.b ? [b] : []))
    return () => {
      offA()
      offB()
    }
  }, [])

  const [runTargets] = useState(() => {
    const target = (id: string, label: string, fails = false): SendTarget => ({
      id,
      label,
      send: async () => {
        if (fails) throw new Error(`${label} refused it.`)
        setSent((list) => [...list, label])
      },
    })
    return [target("a", "Target A"), target("b", "Target B"), target("refuses", "Target Refuses", true)]
  })
  useEffect(() => {
    const targets = withA ? runTargets : runTargets.slice(1)
    return registerSendTargets((o) =>
      forRunItem(o) && !inboxNow.current.only ? (reversed ? [...targets].reverse() : targets) : [],
    )
  }, [withA, reversed, runTargets])

  useEffect(() => {
    const defs: ObjectActionDef[] = [
      {
        id: "gallery.radial-run.slow",
        label: "Slow work",
        icon: "zap",
        order: 6,
        when: forRunItem,
        run: () =>
          new Promise<void>((resolve, reject) => {
            slow.current = { resolve, reject }
            setSlowState("running")
          }).then(
            () => setSlowState("finished"),
            (e: Error) => {
              setSlowState("failed")
              throw e
            },
          ),
      },
      {
        id: "gallery.radial-run.open",
        label: "Open",
        icon: "external-link",
        order: 7,
        when: forRunItem,
        run: () => {},
      },
    ]
    const off = defs.map((d) => registerObjectAction(d))
    return () => {
      for (const f of off) f()
    }
  }, [])

  const settle = (how: "resolve" | "reject") => {
    const pending = slow.current
    slow.current = null
    if (how === "resolve") pending?.resolve()
    else pending?.reject(new Error("Slow work failed."))
  }

  return (
    <Specimen id="display/radial-actions-run" label="Send to… and slow work on a wheel" wide>
      <ObjectActionToastHost />
      <SelectionDemo />
      <div data-testid="radial-run" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <RadialActions
            obj={RUN_ITEM}
            label="Run actions"
            layout={RUN_LAYOUT}
            count={4}
            includeBuiltins
            onReceipt={() => setReceipts((n) => n + 1)}
            onCancel={() => setCancels((n) => n + 1)}
          />
          <Button size="sm" variant="outline" onClick={() => setWithA(!withA)}>
            {withA ? "Remove target A" : "Restore target A"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setReversed(!reversed)}>
            Reverse targets
          </Button>
          <Button size="sm" variant="outline" onClick={() => setInbox({ only: true, a: true, b: false })}>
            Only inbox A
          </Button>
          <Button size="sm" variant="outline" onClick={() => setInbox((i) => ({ ...i, b: true }))}>
            Enable inbox B
          </Button>
          <Button size="sm" variant="outline" onClick={() => setInbox((i) => ({ ...i, a: false }))}>
            Disable inbox A
          </Button>
          <Button size="sm" variant="outline" onClick={() => settle("resolve")}>
            Finish slow work
          </Button>
          <Button size="sm" variant="outline" onClick={() => settle("reject")}>
            Fail slow work
          </Button>
        </div>
        <Text as="p" role="status" tone="muted" data-testid="radial-run-status">
          {`Receipts: ${receipts}. Cancelled: ${cancels}. Sent: ${sent.length ? sent.join(", ") : "nothing"}. Slow work: ${slowState}.`}
        </Text>
      </div>
    </Specimen>
  )
}
