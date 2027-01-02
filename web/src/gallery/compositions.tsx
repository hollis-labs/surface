import { BookOpen, ClipboardList, Inbox, Layers, Play, Users } from "lucide-react"
import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardWell } from "@/components/ui/card"
import { CodeLines } from "@/components/ui/code-lines"
import { DiagramView } from "@/components/ui/diagram"
import { RevisionCompare } from "@/components/ui/revision-compare"
import { Terminal } from "@/components/ui/terminal"
import { Text } from "@/components/ui/text"
import { BlockColumns, type BlockRegistry } from "../sdk/blocks"
import { DashboardLayout, MetricTile } from "../sdk/dashboard"
import { NearbyChooser } from "../sdk/nearby"
import { ReferenceBlock } from "../sdk/reference-block"
import { ShellHeader } from "../sdk/shell"
import { DashboardParts } from "./dashboard-parts"
import { IllustratedSpecimen } from "./illustrated"
import { stagePng } from "./media-fixtures"
import { RadialRunSpecimen, RadialSpecimens } from "./radial"
import { Section, Specimen } from "./Specimen"

function RouteDemo() {
  const [destination, setDestination] = useState("Inbox")
  return (
    <div className="flex flex-wrap items-center gap-3">
      <NearbyChooser
        label="Route"
        presentation="tiles"
        align="start"
        side="bottom"
        targets={[
          { id: "plan", label: "Plan", icon: <ClipboardList /> },
          { id: "queue", label: "Queue", icon: <Layers /> },
          { id: "inbox", label: "Inbox", icon: <Inbox /> },
          { id: "team", label: "Team", icon: <Users />, disabled: "Read only" },
        ]}
        onChoose={(target) => setDestination(target.label)}
      />
      <span role="status">Task in {destination}</span>
    </div>
  )
}

type Article = { kind: "entry"; title: string; text: string }
const entries: BlockRegistry<Article, string> = {
  entry: ({ block, context }) => (
    <Card>
      <CardContent>
        <Text variant="label" tone="muted">
          {context}
        </Text>
        <Text variant="title" as="h3">
          {block.title}
        </Text>
        <Text as="p">{block.text}</Text>
      </CardContent>
    </Card>
  ),
}

// Simulate a failed first pin and a successful retry. The delay lets a
// reviewer switch metrics before the reply without a live service.
type PinPhase = "idle" | "pinning" | "retry" | "pinned" | "unpinning"
const pinLabels = {
  idle: "Pin metric",
  pinning: "Pinning…",
  retry: "Retry pin",
  pinned: "Unpin metric",
  unpinning: "Unpinning…",
} satisfies Record<PinPhase, string>

function DashboardDemo() {
  const [detail, setDetail] = useState("In review")
  const [pins, setPins] = useState<Record<string, PinPhase>>({})
  const phase = pins[detail] ?? "idle"
  const busy = phase === "pinning" || phase === "unpinning"
  const pinned = phase === "pinned" || phase === "unpinning"
  const failed = phase === "retry"
  const togglePin = async () => {
    if (busy) return
    // Update only the metric that started the write, even after a switch.
    const update = (next: PinPhase) => setPins((prev) => ({ ...prev, [detail]: next }))
    update(pinned ? "unpinning" : "pinning")
    await new Promise((resolve) => setTimeout(resolve, 1200))
    update(pinned ? "idle" : failed ? "pinned" : "retry")
  }
  return (
    <DashboardLayout
      header={
        <Text variant="title" as="h3">
          Work in progress
        </Text>
      }
      metrics={
        <>
          <MetricTile
            label="Active"
            value={6}
            detail="Two teams"
            selected={detail === "Active"}
            onSelect={() => setDetail("Active")}
          />
          <MetricTile
            label="Ready"
            value={3}
            tone="success"
            selected={detail === "Ready"}
            onSelect={() => setDetail("Ready")}
          />
          <MetricTile
            label="In review"
            value={1}
            tone="warning"
            selected={detail === "In review"}
            onSelect={() => setDetail("In review")}
          />
        </>
      }
      inspector={
        <Card>
          <CardContent className="flex flex-col gap-3">
            <Text variant="title">{detail}</Text>
            <Text as="p" tone="muted">
              {
                {
                  Active: "Six jobs are running.",
                  Ready: "Three jobs can start.",
                  "In review": "Check the revised brief.",
                }[detail]
              }
            </Text>
            <CardWell
              key={detail}
              role={failed ? "alert" : "status"}
              tone={failed ? "destructive" : "info"}
              label={failed ? "Pin failed" : "Pin status"}
            >
              {failed ? "Simulated failure. Still unpinned." : pinned ? "Pinned" : "Not pinned"}
            </CardWell>
          </CardContent>
          <CardFooter>
            <Button variant="outline" className="min-w-28" disabled={busy} focusableWhenDisabled onClick={togglePin}>
              {pinLabels[phase]}
            </Button>
          </CardFooter>
        </Card>
      }
    >
      <Text variant="chrome" tone="muted">
        Select a metric to inspect it. In this demo, the first pin fails so you can try again.
      </Text>
    </DashboardLayout>
  )
}

export function Compositions() {
  const [inspected, setInspected] = useState(false)
  const [playing, setPlaying] = useState(false)
  return (
    <Section title="Application composition">
      <Specimen id="display/dashboard" label="Dashboard with a contextual inspector" wide>
        <DashboardDemo />
      </Specimen>
      <Specimen id="display/activity" label="Activity by interval and recent events" wide>
        <DashboardParts />
      </Specimen>
      <Specimen id="display/illustrated" label="Illustrated collections and reading layout" wide>
        <IllustratedSpecimen />
      </Specimen>
      <Specimen id="display/code-lines" label="Cited lines">
        <CodeLines
          lines={[
            [{ text: "const ", role: "keyword" }, { text: "scale = 2" }],
            [{ text: "render", role: "function" }, { text: "(scale)" }],
          ]}
          start={8}
          mark={[9, 9]}
        />
      </Specimen>
      <Specimen id="display/terminal" label="Read-only transcript">
        <div className="h-36 min-w-0 w-full">
          <Terminal socketUrl="" active={false} transcript={"$ make check\r\n✓ Ready for review\r\n"} />
        </div>
      </Specimen>
      <Specimen id="display/revision-compare" label="Revision pins">
        <RevisionCompare
          before={{ source: stagePng, label: "Draft", revision: "a" }}
          after={{ source: stagePng, label: "Revised", revision: "b" }}
          marks={[
            { id: "door", revision: "a", x: 0.28, y: 0.55, body: "Move entrance" },
            { id: "entry", revision: "b", x: 0.68, y: 0.55, body: "New entrance" },
          ]}
        />
      </Specimen>
      <Specimen id="display/diagram" label="A diagram in a release note" wide>
        <DiagramView
          title="Release path"
          body={{
            groups: [{ id: "checks", label: "Continuous integration", tone: "blue" }],
            nodes: [
              { id: "change", label: "Pull request", icon: "git-pull-request", subtitle: "Ready for review" },
              { id: "build", label: "Build", group: "checks", icon: "package", tone: "amber" },
              { id: "test", label: "Browser tests", group: "checks", icon: "monitor", tone: "teal" },
              { id: "ship", label: "Release", icon: "rocket", tone: "green", subtitle: "Stable channel" },
            ],
            edges: [
              { from: "change", to: "build" },
              { from: "build", to: "test" },
              { from: "test", to: "ship", label: "pass" },
            ],
          }}
        />
      </Specimen>
      <Specimen id="display/nearby" label="Drag a task a short distance or select a destination">
        <RouteDemo />
      </Specimen>
      <RadialSpecimens />
      <RadialRunSpecimen />
      <Specimen id="display/reference" label="Inspect a reference">
        <ReferenceBlock
          record={{
            kindLabel: "Task",
            canonical: "TASK-18",
            title: "Review the brief",
            description: "Confirm the revised scope.",
          }}
          inspect={() => setInspected(true)}
        />
        {inspected && <Text role="status">Assigned to the editorial team for Friday.</Text>}
      </Specimen>
      <Specimen id="display/columns" label="Two columns sharing a block registry" wide>
        <BlockColumns<Article, string>
          registry={entries}
          context="Field guide"
          main={[{ id: "station", kind: "entry", title: "Ferry landing", text: "The last boat leaves at sunset." }]}
          side={[{ id: "route", kind: "entry", title: "Crossing", text: "Follow the blue markers." }]}
        >
          {(main, side) => (
            <div className="grid gap-3 @2xl:grid-cols-2">
              {main}
              {side}
            </div>
          )}
        </BlockColumns>
      </Specimen>
      <Specimen id="display/shell" label="Single workspace header in a local preview" wide>
        <ShellHeader className="flex flex-wrap items-center gap-2">
          <BookOpen size={16} />
          <Text variant="title" className="mr-auto">
            Field guide
          </Text>
          <Badge>{playing ? "Playing" : "Ready"}</Badge>
          <Button onClick={() => setPlaying(!playing)}>
            <Play />
            {playing ? "Pause" : "Play"}
          </Button>
        </ShellHeader>
      </Specimen>
    </Section>
  )
}
