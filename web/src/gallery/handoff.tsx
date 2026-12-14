/** The handoff card: the real component, drawn from fixtures. All content here is simulated for review.
 * Answering does nothing outside the card's own state: Review handoff, Link note and the checklist toggle
 * only change what the card shows. */
import {
  ArrowRightLeftIcon,
  CheckIcon,
  Columns3Icon,
  FileTextIcon,
  GitPullRequestIcon,
  LinkIcon,
  NotebookPenIcon,
  Undo2Icon,
} from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { AgentOrb } from "@/components/ui/agent-orb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CiteChip } from "@/components/ui/cite-chip"
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import {
  HandoffCard,
  HandoffCardActions,
  HandoffCardBody,
  HandoffCardDescription,
  HandoffCardDetail,
  HandoffCardHeader,
  HandoffCardOverflow,
  HandoffCardReferences,
  HandoffCardReview,
  HandoffCardTitle,
  HandoffCardVisual,
} from "@/components/ui/handoff-card"
import { Item, ItemContent, ItemGroup, ItemTitle, ItemTrailing } from "@/components/ui/item"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { usePressGuard } from "./guards"
import { PreviewLab, useRefreshFocus } from "./PreviewLab"
import { Section, Specimen } from "./Specimen"

const CHECKLIST = [
  { id: "spec", title: "Cite spec", state: "Ready", tone: "success" },
  { id: "keys", title: "Keyboard path", state: "Needs a check", tone: "warning" },
  { id: "pr", title: "PR #184", state: "Open", tone: "info" },
] as const

const NOTES = [
  { id: "inline", title: "Inline Cite previews", meta: "Product · edited today 10:18" },
  { id: "keys", title: "Keyboard path checklist", meta: "QA · edited yesterday" },
  { id: "release", title: "Release notes draft", meta: "Docs · edited Monday" },
] as const

/** A small local picker over synthetic notes: a radio group with arrow, Home, End and Space or Enter, and one
 * tab stop (the chosen note, or the first). Nothing is linked until the form's Link note is pressed. */
function NotePicker({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const group = useRef<HTMLDivElement>(null)
  const current = NOTES.findIndex((n) => n.id === value)
  const tabbable = current >= 0 ? current : 0
  // Focus lands on the tab stop when the picker opens (a div takes no autoFocus).
  useEffect(() => {
    group.current?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')?.focus()
  }, [])
  const go = (i: number) => {
    const n = (i + NOTES.length) % NOTES.length
    onChange(NOTES[n]?.id ?? "")
    group.current?.querySelectorAll<HTMLElement>("[role=radio]")[n]?.focus()
  }
  return (
    <ItemGroup
      ref={group}
      role="radiogroup"
      aria-label="Notes to link"
      density="dense"
      onKeyDown={(e) => {
        const at = Math.max(current, 0)
        if (e.key === "ArrowDown" || e.key === "ArrowRight") go(at + 1)
        else if (e.key === "ArrowUp" || e.key === "ArrowLeft") go(at - 1)
        else if (e.key === "Home") go(0)
        else if (e.key === "End") go(NOTES.length - 1)
        else if (e.key === " " || e.key === "Enter") {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-note]")?.dataset.note
          if (!id) return
          onChange(id)
        } else return
        e.preventDefault()
      }}
    >
      {NOTES.map((n, i) => (
        <Item
          key={n.id}
          size="dense"
          className="flex-wrap"
          role="radio"
          aria-checked={value === n.id}
          tabIndex={i === tabbable ? 0 : -1}
          selected={value === n.id}
          onClick={() => onChange(n.id)}
          data-note={n.id}
          data-testid={`note-${n.id}`}
        >
          <ItemContent className="min-w-0 flex-[1_1_auto]">
            <ItemTitle className="line-clamp-none whitespace-normal group-data-[size=dense]/item:overflow-visible group-data-[size=dense]/item:whitespace-normal">
              {n.title}
            </ItemTitle>
          </ItemContent>
          <ItemTrailing className="max-w-full whitespace-normal">
            <span className="type-meta text-muted-foreground">{n.meta}</span>
          </ItemTrailing>
        </Item>
      ))}
    </ItemGroup>
  )
}

type Panel = "none" | "review" | "link"

/** The example handoff, with its own small state: one open panel at a time (the review or the note picker),
 * accepted, the linked note, the checklist.
 * Review handoff opens a bounded local review; only Confirm moves the card to With Nova, carrying the one
 * optional message. Link note opens a picker over synthetic notes; only its Link note links one, and Remove link
 * unlinks. Cancel and Escape close either panel and keep the review draft; focus returns to the control that opened
 * it (after Confirm to Undo, after Undo to Review handoff). `container` is where the overflow menu is drawn (a
 * preview boundary passes itself). */
export function HandoffExample({
  container,
  detail: initialDetail = false,
  animated = false,
  panel: initialPanel = "none",
  message: initialMessage = "",
  linked: initialLinked = null,
  simulate = false,
}: {
  /** Offer Simulate change in the review (the Foundation preview does), to show a handoff changing under a review. */
  simulate?: boolean
  container?: HTMLElement | null
  detail?: boolean
  animated?: boolean
  panel?: Panel
  message?: string
  linked?: string | null
}) {
  const [accepted, setAccepted] = useState(false)
  const [panel, setPanel] = useState<Panel>(initialPanel)
  const [message, setMessage] = useState(initialMessage)
  const [sent, setSent] = useState("")
  const [linked, setLinked] = useState<string | null>(initialLinked)
  const [choice, setChoice] = useState<string | null>(initialLinked)
  const [detail, setDetail] = useState(initialDetail)
  const [picked, setPicked] = useState("spec")
  // The handoff can change under an open review (simulated): the review says so and Confirm waits for the update.
  const [changed, setChanged] = useState(false)
  const { refresh, revision } = useRefreshFocus<HTMLDivElement>(changed)
  const [specRev, setSpecRev] = useState(12)
  const { protectFocus, guard } = usePressGuard()
  const reviewRef = useRef<HTMLButtonElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const linkRef = useRef<HTMLButtonElement>(null)
  const was = useRef({ panel: initialPanel, accepted: false })
  const reviewId = useId()
  const linkId = useId()
  const linkedNote = NOTES.find((n) => n.id === linked)
  const openLink = () => {
    setChoice(linked)
    setPanel("link")
  }
  // Focus follows the card: a closed panel returns focus to what opened it (Review handoff, or Undo after
  // Confirm; Link note), and Undo returns it to Review handoff. Moving between the two panels leaves focus to
  // the new panel's first field.
  useEffect(() => {
    const from = was.current
    if (panel === "none" && from.panel === "review") (accepted ? undoRef : reviewRef).current?.focus()
    else if (panel === "none" && from.panel === "link") linkRef.current?.focus()
    else if (panel === "none" && from.accepted && !accepted) reviewRef.current?.focus()
    was.current = { panel, accepted }
  }, [panel, accepted])
  return (
    <>
      <HandoffCard aria-label="Agent handoff TASK-184" {...guard}>
        <HandoffCardHeader taskId="TASK-184">Agent handoff</HandoffCardHeader>
        <HandoffCardVisual from="Atlas" to="Nova" animated={animated} />
        <HandoffCardBody>
          <HandoffCardTitle>Build inline Cite previews</HandoffCardTitle>
          <HandoffCardDescription>
            Show the source on hover or focus. Keep the full record accessible without leaving the conversation.
          </HandoffCardDescription>
          <HandoffCardReferences>
            <CiteChip appearance="reference" icon={<FileTextIcon />} label="Cite spec" />
            <CiteChip appearance="reference" icon={<GitPullRequestIcon />} label="PR #184" />
            {linkedNote && <CiteChip appearance="reference" icon={<NotebookPenIcon />} label={linkedNote.title} />}
          </HandoffCardReferences>
        </HandoffCardBody>
        {detail && (
          <HandoffCardDetail aria-label="Handoff checklist">
            <div>
              <Badge variant="secondary" size="xs" tone={accepted ? "success" : "warning"} dot>
                {accepted ? "With Nova" : "Review waiting"}
              </Badge>
            </div>
            <ItemGroup density="dense" aria-label="Attached">
              {CHECKLIST.map((r) => (
                <Item
                  key={r.id}
                  as="button"
                  size="dense"
                  selected={picked === r.id}
                  onClick={() => setPicked(r.id)}
                  data-testid={`handoff-row-${r.id}`}
                >
                  <ItemContent>
                    <ItemTitle>{r.title}</ItemTitle>
                  </ItemContent>
                  <ItemTrailing>
                    <Badge variant="secondary" size="xs" tone={r.tone} dot>
                      {r.state}
                    </Badge>
                  </ItemTrailing>
                </Item>
              ))}
            </ItemGroup>
          </HandoffCardDetail>
        )}
        {sent && (
          <HandoffCardDetail aria-label="Message to Nova">
            <p className="type-chrome text-muted-foreground">Your message to Nova</p>
            <p className="type-body wrap-break-word whitespace-pre-line text-(--sd-body-ink)">{sent}</p>
          </HandoffCardDetail>
        )}
        {panel === "review" && !accepted && (
          <HandoffCardReview
            id={reviewId}
            title="Review handoff to Nova"
            confirmIcon={<ArrowRightLeftIcon data-icon="inline-start" />}
            confirmDisabled={changed}
            onCancel={() => {
              setPanel("none")
            }}
            onConfirm={() => {
              if (changed || accepted) return
              protectFocus()
              setSent(message.trim())
              setAccepted(true)
              setPanel("none")
            }}
            extra={
              changed && (
                <Button
                  ref={refresh}
                  type="button"
                  variant="outline"
                  size="control"
                  onClick={() => {
                    setSpecRev((r) => r + 1)
                    setChanged(false)
                  }}
                >
                  Show updated summary
                </Button>
              )
            }
            summary={
              <div ref={revision} tabIndex={-1} className="flex items-center gap-3">
                <AgentOrb agent={2} size={36} />
                <div className="flex min-w-0 flex-col">
                  <span className="type-chrome font-semibold text-foreground">Nova · Engineer</span>
                  <span className="type-body text-(--sd-body-ink)">
                    {`Verify keyboard access and return focus to the source. Included: Cite spec${specRev > 12 ? ` (rev ${specRev})` : ""} and PR #184`}
                    {linkedNote ? `, plus your linked note “${linkedNote.title}”` : ""}.
                  </span>
                </div>
              </div>
            }
          >
            {changed && (
              <p role="alert" className="type-body text-attention">
                This handoff changed while you were reviewing: Cite spec is now rev {specRev + 1}. Show the updated
                summary before confirming. Your message is kept.
              </p>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${reviewId}-message`}>Message to Nova (optional)</Label>
              <Textarea
                id={`${reviewId}-message`}
                autoFocus
                rows={3}
                value={message}
                placeholder="Add context for Nova before it resumes"
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
          </HandoffCardReview>
        )}
        {panel === "link" && (
          <HandoffCardReview
            id={linkId}
            title="Link a note to this handoff"
            confirmLabel="Link note"
            confirmIcon={<LinkIcon data-icon="inline-start" />}
            confirmDisabled={!choice}
            onCancel={() => setPanel("none")}
            onConfirm={() => {
              setLinked(choice)
              setPanel("none")
            }}
            extra={
              linked ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="control"
                  onClick={() => {
                    setLinked(null)
                    setChoice(null)
                    setPanel("none")
                  }}
                >
                  Remove link
                </Button>
              ) : undefined
            }
          >
            <NotePicker value={choice} onChange={setChoice} />
          </HandoffCardReview>
        )}
        {panel === "none" && (
          <HandoffCardActions>
            {accepted ? (
              <>
                <Badge variant="secondary" tone="success" dot>
                  With Nova
                </Badge>
                <Button
                  ref={undoRef}
                  variant="ghost"
                  size="control"
                  onClick={() => {
                    protectFocus()
                    setAccepted(false)
                    setSent("")
                  }}
                >
                  <Undo2Icon data-icon="inline-start" />
                  Undo
                </Button>
              </>
            ) : (
              <Button
                ref={reviewRef}
                size="control"
                onClick={() => {
                  protectFocus()
                  setPanel("review")
                }}
              >
                <ArrowRightLeftIcon data-icon="inline-start" />
                Review handoff
              </Button>
            )}
            <Button ref={linkRef} variant="ghost" size="control" onClick={openLink}>
              {linked ? <CheckIcon data-icon="inline-start" /> : <LinkIcon data-icon="inline-start" />}
              {linked ? "Note linked" : "Link note"}
            </Button>
            <HandoffCardOverflow label="More handoff actions" container={container}>
              <DropdownMenuItem>
                <NotebookPenIcon />
                Open linked note
              </DropdownMenuItem>
              <DropdownMenuItem>
                <Columns3Icon />
                Show on board
              </DropdownMenuItem>
              {linked ? (
                <DropdownMenuItem onClick={() => setLinked(null)}>
                  <LinkIcon />
                  Remove link
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => window.setTimeout(openLink, 0)}>
                  <LinkIcon />
                  Link note…
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={detail} onCheckedChange={setDetail}>
                Show checklist
              </DropdownMenuCheckboxItem>
            </HandoffCardOverflow>
          </HandoffCardActions>
        )}
      </HandoffCard>
      {simulate && panel === "review" && !changed && (
        <PreviewLab subject="Handoff" action="Simulate change" onSimulate={() => setChanged(true)} />
      )}
    </>
  )
}

export function Handoff() {
  return (
    <Section
      title="Handoff card"
      about="One agent passing a task to another. Review handoff opens a local review with one optional message; Confirm moves the card to With Nova. Link note opens a picker over synthetic notes. Nothing leaves the card; simulated content."
    >
      <Specimen id="cards/handoff-card" label="default">
        <div className="w-full max-w-2xl">
          <HandoffExample />
        </div>
      </Specimen>
      <Specimen id="cards/handoff-card-checklist" label="with the checklist shown">
        <div className="w-full max-w-2xl">
          <HandoffExample detail />
        </div>
      </Specimen>
      <Specimen id="cards/handoff-card-review" label="review open, with a draft message">
        <div className="w-full max-w-2xl">
          <HandoffExample panel="review" message="Please keep the hover delay at 240 ms." />
        </div>
      </Specimen>
      <Specimen id="cards/handoff-card-notes" label="note picker open, one note already linked">
        <div className="w-full max-w-2xl">
          <HandoffExample panel="link" linked="keys" />
        </div>
      </Specimen>
      <Specimen id="cards/handoff-card-narrow" label="in a phone-width column">
        <div className="w-full max-w-sm">
          <HandoffExample />
        </div>
      </Specimen>
      <Specimen id="cards/handoff-card-animated" label="animated halo (off under reduced motion)">
        <div className="w-full max-w-2xl">
          <HandoffExample animated />
        </div>
      </Specimen>
    </Section>
  )
}
