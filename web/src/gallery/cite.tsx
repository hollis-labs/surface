/** References: the chip in each state, its card, and the hover card that holds it. From fixtures. */
import { Bot, Brain, Copy, FileText, GitPullRequest, Link2, ListChecks, Maximize2, Package, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CiteCard, CiteRecordHeader } from "@/components/ui/cite-card"
import { CiteChip } from "@/components/ui/cite-chip"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { Markdown } from "@/components/ui/markdown"
import { CitePreviews } from "./cite-previews"
import { Section, Specimen } from "./Specimen"

const TASK = {
  kindLabel: "Torque task",
  canonical: "CW-20261119-0064",
  title: "Port Cite to Surface",
  description:
    "References in any text become chips with a hover card and an open action, resolved by the module that owns them.",
  status: { label: "in_progress", tone: "info" as const },
  fields: [
    { label: "Priority", value: "P2" },
    { label: "Project", value: "PRJ-20260101-0001", mono: true },
    { label: "Tags", value: "surface, cite" },
  ],
  updated: "updated 12m ago",
}

const actions = (
  <>
    <Button variant="ghost" size="xs">
      <Copy />
      Copy id
    </Button>
    <Button variant="outline" size="xs">
      <Maximize2 />
      Open
    </Button>
  </>
)

export function Cite() {
  return (
    <>
      <Section title="Cite chip" about="A reference inline in text, in each state it is drawn in.">
        <Specimen id="cite/chip-states" label="states" wide>
          <p className="text-sm leading-relaxed">
            Found <CiteChip state="found" icon={<ListChecks />} label="Task: Port Cite to Surface" />, loading{" "}
            <CiteChip state="loading" icon={<Brain />} label="01M7…EN4Q" />, not found{" "}
            <CiteChip state="not-found" icon={<ListChecks />} label="CW-20990101-0001" />, failed{" "}
            <CiteChip state="error" icon={<Zap />} label="fragment abababab" />, not resolved here{" "}
            <CiteChip state="unsupported" icon={<Link2 />} label="example.com/docs" /> and from code{" "}
            <CiteChip state="found" mono icon={<FileText />} label="main.go:42" />.
          </p>
        </Specimen>
        <Specimen
          id="cite/chip-families"
          label="coloured by kind family (palettes with kind roles; neutral elsewhere)"
          wide
        >
          <p className="text-sm leading-relaxed">
            The preview{" "}
            <CiteChip
              state="found"
              family="ref"
              data-kind="artifact"
              icon={<Package />}
              label="cite-previews/index.html"
            />
            , the task{" "}
            <CiteChip
              state="found"
              family="task"
              data-kind="torque.task"
              icon={<ListChecks />}
              label="CW-20990101-0002"
            />
            , the pull request{" "}
            <CiteChip state="found" family="forge" data-kind="forge.pr" icon={<GitPullRequest />} label="surface#412" />
            , the file{" "}
            <CiteChip state="found" family="file" data-kind="path" icon={<FileText />} label="cite-chip.tsx:18" />, the
            handoff{" "}
            <CiteChip
              state="found"
              family="knowledge"
              data-kind="tesseract.key"
              icon={<Brain />}
              label="Handoff: Cite build"
            />{" "}
            and the session{" "}
            <CiteChip
              state="idle"
              family="agent"
              data-kind="tether.session"
              icon={<Bot />}
              label="atlas.mq7k2x9p4c1d0e"
            />
            . A web page:{" "}
            <CiteChip data-kind="url" state="unsupported" family="ref" icon={<Link2 />} label="example.com/docs" />, and
            one still being looked up{" "}
            <CiteChip
              state="loading"
              family="task"
              data-kind="torque.task"
              icon={<ListChecks />}
              label="CW-20990101-0003"
            />
            .
          </p>
          <Markdown>{"A Markdown link: [the release notes](https://example.com/notes), in the link colour."}</Markdown>
        </Specimen>
        <Specimen id="cite/chip-label" label="label size, standing alone in a row of references">
          <div className="flex flex-wrap gap-2">
            <CiteChip size="label" state="found" icon={<ListChecks />} label="Task: Port Cite to Surface" />
            <CiteChip size="label" state="loading" icon={<Brain />} label="01M7…EN4Q" />
            <CiteChip size="label" state="not-found" icon={<ListChecks />} label="CW-20990101-0001" />
            <CiteChip size="label" state="found" mono icon={<FileText />} label="main.go:42" />
          </div>
        </Specimen>
      </Section>
      <Section title="Cite card" about="What a reference stands for; one card for every kind.">
        <Specimen id="cite/card-ready" label="ready">
          <div className="w-92 rounded-lg p-2.5 ring-1 ring-foreground/10">
            <CiteCard icon={<ListChecks />} {...TASK} actions={actions} />
          </div>
        </Specimen>
        <Specimen id="cite/card-states" label="loading, not found, error">
          <div className="flex w-92 flex-col gap-3">
            <div className="rounded-lg p-2.5 ring-1 ring-foreground/10">
              <CiteCard
                phase="loading"
                icon={<Brain />}
                kindLabel="Tesseract item"
                canonical="01M7T1BJ53BCQWTPC844XEEN4Q"
                title="01M7…EN4Q"
              />
            </div>
            <div className="rounded-lg p-2.5 ring-1 ring-foreground/10">
              <CiteCard
                phase="not-found"
                icon={<ListChecks />}
                kindLabel="Torque task"
                canonical="CW-20990101-0001"
                title="Not found"
                note="It may have been deleted, or it may not be readable."
              />
            </div>
            <div className="rounded-lg p-2.5 ring-1 ring-foreground/10">
              <CiteCard
                phase="error"
                icon={<Zap />}
                kindLabel="Fragment"
                canonical="abababab…"
                title="Could not be looked up"
                error="the Fragments Engine could not be reached"
              />
            </div>
          </div>
        </Specimen>
      </Section>
      <CitePreviews />
      <Section title="Cite record header" about="The head of a record read whole, in the record window.">
        <Specimen id="cite/record-header" label="a task" wide>
          <CiteRecordHeader icon={<ListChecks />} {...TASK} actions={actions} />
        </Specimen>
      </Section>
      <Section title="Hover card" about="A card shown while the pointer rests on its trigger.">
        <Specimen id="cite/hover-card" label="a chip with its card">
          <p className="text-sm">
            Hover{" "}
            <HoverCard>
              <HoverCardTrigger
                render={<CiteChip state="found" icon={<ListChecks />} label="Task: Port Cite to Surface" />}
              />
              <HoverCardContent className="w-92" align="start">
                <CiteCard icon={<ListChecks />} {...TASK} actions={actions} />
              </HoverCardContent>
            </HoverCard>{" "}
            for its card.
          </p>
        </Specimen>
      </Section>
    </>
  )
}
