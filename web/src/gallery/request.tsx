/** The grouped request: the real component, drawn from fixtures. All content here is simulated for review. Nothing
 * is sent: Send only records one response on the card itself (answers and the one optional message together), and
 * the draft is held in this component's state, not stored anywhere. A single simple question is not a card; the
 * plain question below shows how it stays a message. */
import { ChevronDownIcon, ChevronUpIcon, CircleCheckIcon, RotateCcwIcon, SendIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { AgentOrb } from "@/components/ui/agent-orb"
import { Button } from "@/components/ui/button"
import {
  GroupedRequest,
  GroupedRequestProgress,
  GroupedRequestQuestion,
  GroupedRequestReview,
  GroupedRequestSource,
} from "@/components/ui/grouped-request"
import {
  PermissionCardActions,
  PermissionCardBody,
  PermissionCardDescription,
  PermissionCardFooter,
  PermissionCardOutcome,
  PermissionCardSender,
  PermissionCardTitle,
} from "@/components/ui/permission-card"
import { Textarea } from "@/components/ui/textarea"
import { usePressGuard } from "./guards"
import { PreviewLab, useRefreshFocus } from "./PreviewLab"
import { Section, Specimen } from "./Specimen"

type Phase = "answering" | "review" | "sent"

interface Question {
  id: string
  question: string
  choices: readonly { id: string; label: string }[]
  recommended: string
  reason: string
}

const choose = (...labels: string[]) => labels.map((label) => ({ id: label, label }))

/** The kit's grouped request: three questions. */
const CITE_QUESTIONS: readonly Question[] = [
  {
    id: "layout",
    question: "Where should previews open?",
    choices: choose("Inline", "Side panel", "Dialog"),
    recommended: "Inline",
    reason: "It keeps the reader in the conversation, with no second surface to manage.",
  },
  {
    id: "detail",
    question: "How much should we show?",
    choices: choose("Summary", "Full record"),
    recommended: "Summary",
    reason: "A summary reads at a glance. The full record is one step away.",
  },
  {
    id: "timing",
    question: "When should the change roll out?",
    choices: choose("After review", "Next sprint"),
    recommended: "After review",
    reason: "A review first catches keyboard problems before anyone depends on it.",
  },
]

/** Study 19's four-question batch. */
const REVIEW_QUESTIONS: readonly Question[] = [
  {
    id: "lead",
    question: "What should lead the review?",
    choices: choose("Changes first", "Full walkthrough"),
    recommended: "Changes first",
    reason: "Reviewers decide faster when they see what changed before the story.",
  },
  {
    id: "layouts",
    question: "Which layouts should I include?",
    choices: choose("Both sizes", "Desktop", "Mobile"),
    recommended: "Both sizes",
    reason: "The narrow layout is where most keyboard and wrapping problems show up.",
  },
  {
    id: "evidence",
    question: "How should I show the evidence?",
    choices: choose("Side by side", "Slider", "Links only"),
    recommended: "Side by side",
    reason: "Both states stay visible at once, with nothing to drag.",
  },
  {
    id: "detail",
    question: "How much detail should I add?",
    choices: choose("Key decisions", "Full notes"),
    recommended: "Key decisions",
    reason: "A short list is read; long notes are linked instead.",
  },
]

interface Fixture {
  questions: readonly Question[]
  status: string
  title: string
  description: string
  details: readonly string[]
  source: string
  /** The source's revision as the card shows it (rev 12, r3), for a revision number. */
  sourceRev: number
  revLabel: (n: number) => string
  scope: string
  requestId: string
}

const CITE: Fixture = {
  questions: CITE_QUESTIONS,
  status: "Design choices",
  title: "How should Cite previews work?",
  description: "These defaults keep chat readable and give us a review before rollout.",
  details: ["Cite previews", "SUR-184", "studio-02"],
  source: "Cite spec",
  sourceRev: 12,
  revLabel: (n) => `rev ${n}`,
  scope: "Preview plan only. Nothing rolls out.",
  requestId: "request-184",
}

const REVIEW: Fixture = {
  questions: REVIEW_QUESTIONS,
  status: "Review packet",
  title: "What should the design review packet hold?",
  description: "Four defaults for a quick review. Change any of them before I put the packet together.",
  details: ["Chat review", "UI-219", "studio-03"],
  source: "Review handoff",
  sourceRev: 3,
  revLabel: (n) => `r${n}`,
  scope: "Review packet only. Nothing is published.",
  requestId: "request-219",
}

const recommendedAnswers = (qs: readonly Question[]) => Object.fromEntries(qs.map((q) => [q.id, q.recommended]))

/** The request with its own small state: the answers (the recommended ones to start), the one optional message, the
 * phase (answering, reviewing, sent) and whether it is folded. Everything is kept while the person folds it, reviews
 * or edits. Sending is one step: the answers and the message go into one response, shown as the receipt. Focus moves
 * only because of what the person does: to the review, back to Review, to the receipt, and to the first question on
 * Try again. */
export function RequestExample({
  fixture = CITE,
  answers: initialAnswers,
  message: initialMessage = "",
  phase: initialPhase = "answering",
  folded: initialFolded = false,
  stale: initialStale = false,
}: {
  fixture?: Fixture
  answers?: Record<string, string>
  message?: string
  phase?: Phase
  folded?: boolean
  /** Start with the source changed under the draft, for the stale specimen. */
  stale?: boolean
}) {
  const qs = fixture.questions
  const [answers, setAnswers] = useState<Record<string, string>>({ ...recommendedAnswers(qs), ...initialAnswers })
  const [message, setMessage] = useState(initialMessage)
  const [phase, setPhase] = useState<Phase>(initialPhase)
  const [folded, setFolded] = useState(initialFolded)
  const [rev, setRev] = useState(1)
  // The source can move under the draft (simulated): the draft is kept, Send and Review wait for a refresh.
  const [stale, setStale] = useState(initialStale)
  const { refresh, revision } = useRefreshFocus<HTMLDListElement>(stale)
  const [showSource, setShowSource] = useState(false)
  const [srcRev, setSrcRev] = useState(fixture.sourceRev)
  const { guard } = usePressGuard()
  const submitted = useRef(initialPhase === "sent")
  const [sent, setSent] = useState<{ answers: Record<string, string>; message: string } | null>(
    initialPhase === "sent"
      ? { answers: { ...recommendedAnswers(qs), ...initialAnswers }, message: initialMessage }
      : null,
  )
  // Focus follows only what the person does here; a card drawn already reviewed or sent leaves focus alone.
  const [focusReceipt, setFocusReceipt] = useState(false)
  const review = useRef<HTMLElement>(null)
  const reviewButton = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLElement>(null)
  const was = useRef(initialPhase)
  useEffect(() => {
    if (was.current !== phase) {
      if (phase === "review") review.current?.focus()
      if (phase === "answering" && was.current === "review") reviewButton.current?.focus()
      if (phase === "answering" && was.current === "sent")
        card.current?.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus()
    }
    was.current = phase
  }, [phase])
  const n = qs.length
  const to = "Nova"
  const label = (q: Question) => q.choices.find((c) => c.id === answers[q.id])?.label ?? ""
  const ticks = qs.map((q) => ({ id: q.id, on: answers[q.id] === q.recommended }))
  const kept = ticks.filter((t) => t.on).length
  const send = () => {
    if (stale || submitted.current) return
    submitted.current = true
    setSent({ answers, message })
    setFocusReceipt(true)
    setPhase("sent")
  }
  const reset = () => {
    submitted.current = false
    setAnswers(recommendedAnswers(qs))
    setMessage("")
    setSent(null)
    setFocusReceipt(false)
    setRev((r) => r + 1)
    setPhase("answering")
  }
  const progress = (
    <div className="flex items-center justify-between gap-2">
      <GroupedRequestProgress compact recommended={ticks}>
        {kept}/{n} recommended
      </GroupedRequestProgress>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={showSource}
          onClick={() => setShowSource((v) => !v)}
        >
          Source
          {showSource ? <ChevronUpIcon /> : <ChevronDownIcon />}
        </Button>
        {phase === "answering" && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-expanded={!folded}
            aria-label={folded ? "Open the questions" : "Fold the questions"}
            onClick={() => {
              setFolded((v) => !v)
            }}
          >
            {folded ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        )}
      </div>
    </div>
  )
  return (
    <>
      <GroupedRequest
        ref={card}
        aria-label={`Grouped request ${fixture.details[1]}`}
        {...guard}
        onKeyDown={(e) => {
          // Escape in the review goes back to the answers (nothing is sent or discarded) and focus returns to Review.
          if (e.key === "Escape" && phase === "review" && !e.defaultPrevented) {
            e.preventDefault()
            setPhase("answering")
          }
        }}
      >
        <PermissionCardSender agent={2} name={to} status={fixture.status} details={fixture.details} />
        {phase === "sent" && sent ? (
          <PermissionCardOutcome
            focusOnMount={focusReceipt}
            icon={<CircleCheckIcon />}
            title="Sent as one response"
            note="Recorded in this preview only. Nothing left this page."
            details={[
              { label: "Delivery", value: `local-${fixture.requestId}-r${rev}` },
              { label: "Source", value: `${fixture.source} · ${fixture.revLabel(srcRev)}` },
            ]}
            action={
              <Button variant="outline" size="control" onClick={reset}>
                <RotateCcwIcon data-icon="inline-start" />
                Try again
              </Button>
            }
          >
            <GroupedRequestReview
              to={to}
              message={sent.message}
              items={qs.map((q) => ({
                question: q.question,
                answer: q.choices.find((c) => c.id === sent.answers[q.id])?.label ?? "",
                recommended: sent.answers[q.id] === q.recommended,
              }))}
            />
          </PermissionCardOutcome>
        ) : (
          <>
            <PermissionCardBody className="gap-3 pt-3 pb-4">
              <div className="flex flex-col">
                <PermissionCardTitle>
                  {phase === "review" ? `Review what ${to} will receive` : fixture.title}
                </PermissionCardTitle>
                <PermissionCardDescription>
                  {showSource ? fixture.description : fixture.scope}
                </PermissionCardDescription>
              </div>
              {progress}
              {showSource && (
                <GroupedRequestSource
                  ref={revision}
                  tabIndex={-1}
                  source={fixture.source}
                  detail={fixture.revLabel(srcRev)}
                  scope={fixture.scope}
                />
              )}
              {stale && (
                <p role="alert" className="type-body text-attention">
                  This request changed: {fixture.source} is now {fixture.revLabel(srcRev + 1)}. Refresh it before
                  sending. Your answers and message are kept.
                </p>
              )}
              {phase === "answering" && !folded && (
                <div className="flex flex-col gap-3">
                  {qs.map((q) => (
                    <GroupedRequestQuestion
                      key={q.id}
                      compact
                      name={q.id}
                      question={q.question}
                      choices={q.choices}
                      recommended={q.recommended}
                      reason={q.reason}
                      value={answers[q.id] ?? ""}
                      onValueChange={(id) => setAnswers((a) => ({ ...a, [q.id]: id }))}
                    />
                  ))}
                </div>
              )}
              {phase === "answering" && folded && message.trim() && (
                <p className="type-label text-muted-foreground">Your message to {to} is kept with the draft.</p>
              )}
              {phase === "review" && (
                <section ref={review} tabIndex={-1} aria-label="Answers to send" className="outline-none">
                  <GroupedRequestReview
                    to={to}
                    message={message}
                    items={qs.map((q) => ({
                      question: q.question,
                      answer: label(q),
                      recommended: answers[q.id] === q.recommended,
                    }))}
                  />
                </section>
              )}
            </PermissionCardBody>
            <PermissionCardFooter aria-label="Your answers">
              {phase === "answering" && !folded && (
                <Textarea
                  rows={1}
                  className="min-h-10"
                  aria-label={`Optional message for ${to}, sent with the answers`}
                  placeholder={`Add a message for ${to}… (optional)`}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault()
                      send()
                    }
                  }}
                />
              )}
              <PermissionCardActions
                extra={
                  stale && (
                    <Button
                      ref={refresh}
                      type="button"
                      size="control"
                      variant="outline"
                      onClick={() => {
                        setSrcRev((r) => r + 1)
                        setStale(false)
                        setShowSource(true)
                      }}
                    >
                      Refresh request
                    </Button>
                  )
                }
              >
                {phase === "review" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="control"
                    onClick={() => {
                      setPhase("answering")
                    }}
                  >
                    Edit answers
                  </Button>
                ) : (
                  <Button
                    ref={reviewButton}
                    type="button"
                    variant="outline"
                    size="control"
                    disabled={stale}
                    onClick={() => {
                      setFolded(false)
                      setPhase("review")
                    }}
                  >
                    Review
                  </Button>
                )}
                <Button type="button" size="control" disabled={stale} onClick={send}>
                  <SendIcon data-icon="inline-start" />
                  Send {n} answers
                </Button>
              </PermissionCardActions>
            </PermissionCardFooter>
          </>
        )}
      </GroupedRequest>
      {phase !== "sent" && !stale && <PreviewLab subject="Request" onSimulate={() => setStale(true)} />}
    </>
  )
}

/** One simple question is not a card: it is the agent's message, answered in the ordinary composer. */
export function PlainQuestion() {
  return (
    <div data-slot="plain-question" className="flex items-start gap-3 px-1">
      <AgentOrb agent={1} size={34} />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <strong className="type-body font-semibold text-foreground">Scribe</strong>
          <span className="type-label text-muted-foreground">Release notes · DOC-42 · studio-mac</span>
        </div>
        <p className="type-body text-foreground">
          What should I call the new section? I'd use “Preview a reference” so it matches the action in chat.
        </p>
        <p className="type-label text-muted-foreground">
          One simple question stays a message. Answer it in the composer.
        </p>
      </div>
    </div>
  )
}

export function Request() {
  return (
    <Section
      title="Grouped request"
      about="One request from one agent with three or four related questions, each a small radio group with a recommended default and a reason, one optional message and one send. Simulated: nothing is sent. A single simple question stays a plain message."
    >
      <Specimen id="cards/grouped-request" label="three questions, recommended answers chosen">
        <div className="w-full max-w-lg">
          <RequestExample />
        </div>
      </Specimen>
      <Specimen id="cards/grouped-request-four" label="four questions, one changed, with a message">
        <div className="w-full max-w-lg">
          <RequestExample
            fixture={REVIEW}
            answers={{ evidence: "Slider" }}
            message="Keep the walkthrough short: two minutes at most."
          />
        </div>
      </Specimen>
      <Specimen id="cards/grouped-request-review" label="reviewing what will be sent">
        <div className="w-full max-w-lg">
          <RequestExample
            answers={{ layout: "Side panel" }}
            message="Check it with the keyboard first."
            phase="review"
          />
        </div>
      </Specimen>
      <Specimen id="cards/grouped-request-sent" label="sent: the receipt, in this preview only">
        <div className="w-full max-w-lg">
          <RequestExample answers={{ layout: "Side panel" }} message="Check it with the keyboard first." phase="sent" />
        </div>
      </Specimen>
      <Specimen id="cards/grouped-request-folded" label="folded: the draft and message are kept">
        <div className="w-full max-w-lg">
          <RequestExample answers={{ timing: "Next sprint" }} message="Ask me again after the review." folded />
        </div>
      </Specimen>
      <Specimen
        id="cards/grouped-request-stale"
        label="the source changed under the draft: Send waits, the draft is kept"
      >
        <div className="w-full max-w-lg">
          <RequestExample answers={{ layout: "Side panel" }} message="Check it with the keyboard first." stale />
        </div>
      </Specimen>
      <Specimen id="cards/grouped-request-narrow" label="in a phone-width column">
        <div className="w-full max-w-sm">
          <RequestExample fixture={REVIEW} />
        </div>
      </Specimen>
      <Specimen id="cards/grouped-request-plain" label="one simple question stays a plain message">
        <div className="w-full max-w-lg">
          <PlainQuestion />
        </div>
      </Specimen>
    </Section>
  )
}
