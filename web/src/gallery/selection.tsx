import { useEffect, useState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Text } from "@/components/ui/text"
import { createSelectionSession, type SelectionRule } from "../sdk/selection"
import { registerSendTargets } from "../sdk/send-targets"

type Session = ReturnType<typeof createSelectionSession>
const pickup = {
  source: "reader",
  project: "sample",
  mode: "read",
  revision: 1,
  object: { kind: "gallery.link", id: "fixture:item-A", title: "Alpha" },
}
const base: SelectionRule = {
  owner: "module",
  id: "base",
  when: {},
  priority: 0,
  reason: "Default destination",
  target: "pad",
  menu: "General",
}
const rule: SelectionRule = {
  owner: "owner",
  id: "personal",
  when: { classification: "Article", project: "sample", mode: "read" },
  reason: "Links in reading mode",
  priority: 1,
  menu: "Reading",
  target: "review",
}

function Pane({ session, name }: { session: Session; name: string }) {
  const view = useSyncExternalStore(session.subscribe, session.getSnapshot)
  if (!view) return null
  return (
    <Card>
      <CardContent className="flex flex-col gap-1">
        <Text variant="label">
          {name} · {view.classification}
        </Text>
        <Text>
          {view.menu} → {view.suggested?.label ?? "Unavailable"}
        </Text>
        <Text tone="muted">{view.match?.reason}</Text>
        <Button size="sm" variant="outline" disabled={!view.suggested} onClick={() => void view.send()}>
          Route to {view.suggested?.label ?? "…"}
        </Button>
      </CardContent>
    </Card>
  )
}

/** Two consumers of one live selection. Only this fixture supplies the destinations. */
export function SelectionDemo() {
  const [session, setSession] = useState<Session>()
  const [result, setResult] = useState("Nothing sent")
  const [mode, setMode] = useState("read")
  useEffect(() => {
    const s = createSelectionSession({
      classify: (obj) => (obj.kind === "gallery.link" ? "Article" : "Text"),
      menus: { General: ["open", "copy", "send", "pin"], Reading: ["open", "send", "copy", "pin"] },
      fallback: "General",
      rules: [base],
      allowed: (input, id) => input.project === "sample" && ["pad", "review"].includes(id),
    })
    const off = registerSendTargets((obj) =>
      obj.kind === "gallery.link"
        ? ["pad", "review"].map((id) => ({
            id,
            label: id === "pad" ? "Drop Pad" : "Review",
            send: async () => setResult(`Sent to ${id}`),
          }))
        : [],
    )
    s.select(pickup)
    setSession(s)
    return () => {
      s.dispose()
      off()
    }
  }, [])
  if (!session) return null
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => session.setRules([base, rule])}>
          Apply reading rule
        </Button>
        <Button size="sm" variant="outline" onClick={() => session.undo()}>
          Undo rule
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const next = mode === "read" ? "edit" : "read"
            session.select({ ...pickup, mode: next })
            setMode(next)
          }}
        >
          {mode === "read" ? "Edit" : "Read"}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Pane session={session} name="Reader" />
        <Pane session={session} name="Capture" />
      </div>
      <Text tone="muted" role="status">
        {result}
      </Text>
    </div>
  )
}
