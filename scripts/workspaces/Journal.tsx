import { useEffect, useState, useId } from "react"
import { useEvent, type ModuleWeb, type ViewProps } from "@hollis-labs/surface-page/sdk"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

type Clock = { phase: number; user: string }

function Journal({ api, desk, win }: ViewProps) {
  const draftId = useId()
  const [clock, setClock] = useState<Clock>()
  const [draft, setDraft] = useState("")
  const [saved, setSaved] = useState<string>()
  const key = `draft/${encodeURIComponent(win.key ?? "index")}`
  useEffect(() => {
    let live = true
    void api.get<Clock>("clock").then((c) => {
      if (live) setClock(c)
    })
    void api.get<string>(key).then((body) => {
      if (live) {
        setDraft(body)
        setSaved(body)
      }
    })
    return () => {
      live = false
    }
  }, [api, key])
  useEvent("journal.advanced", () => void api.get<Clock>("clock").then(setClock))
  useEffect(() => {
    desk.setDirty(win.id, saved !== undefined && draft !== saved)
  }, [desk, win.id, saved, draft])
  const selection = String(win.state?.selection ?? "")
  if (win.key === "index")
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-5 p-6">
        <span className="text-muted-foreground">{clock?.user} · Personal journal</span>
        <h2 className="type-title">Field records</h2>
        {[
          ["Transit log", "The last bus is expected at the bridge."],
          ["Clinic roster", "The ward needs another volunteer at midnight."],
          ["Field inventory", "Supplies are stored in the old station."],
        ].map(([record, summary]) => (
          <div key={record} className="flex flex-col items-start gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => void desk.run("journal.read", { record })}>
              {record}
            </Button>
            <p className="text-muted-foreground">{summary}</p>
          </div>
        ))}
      </div>
    )
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 p-6">
      <div className="flex items-center justify-between">
        <h2 className="type-title">{win.title}</h2>
        <span className="text-muted-foreground">Shared phase {clock?.phase}</span>
      </div>
      <div className="flex gap-2">
        {["Arrival", "Dusk", "Midnight"].map((s) => (
          <Button
            key={s}
            variant={s === selection ? "default" : "ghost"}
            aria-pressed={selection === s}
            onClick={() => desk.report(win.id, { selection: s })}
          >
            {s}
          </Button>
        ))}
      </div>
      <label htmlFor={draftId} className="flex flex-col gap-2">
        Private draft
        <Textarea
          id={draftId}
          aria-label="Private draft"
          disabled={saved === undefined}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={saved === undefined || saved === draft}
          onClick={() => void api.post(key, { body: draft }).then(() => setSaved(draft))}
        >
          Save privately
        </Button>
        <Button variant="outline" onClick={() => void api.post("advance")}>
          Advance shared phase
        </Button>
      </div>
    </div>
  )
}
export const app = { name: "journals", title: "Field journals" }
export const meta = { home: "journal", menu: null, devOnly: [] }
export const modules: Record<string, ModuleWeb> = { journal: { views: { Journal } } }
