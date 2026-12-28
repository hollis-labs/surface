import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { type ObjectActionDef, type ObjectRef, registerObjectAction } from "../sdk/objectActions"
import { RadialActions, type RadialReceipt } from "../sdk/radial"
import { Specimen } from "./Specimen"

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
