/**
 * Unified Requests window (`surface.requests`, P4).
 *
 * Implements the confirmed Round 2 Requests contract (`requests_one_stream_queue_focus_20261128`):
 * - One stream for questions, approvals, and proposals from every source:
 *   1. Embedded agent question/approval/plan cards
 *   2. Outside seat cards over MCP
 *   3. Seat host tool approvals (`/api/m/chat/h/approvals`)
 *   4. MCP bridge approvals (`subject` starting with `mcp:`)
 *   5. Gatecrasher approvals (`approvals` module cards & `approvals.secret`)
 *   6. Align proposals (`/api/m/align/proposals`)
 * - Two views under one switcher: `Queue` (queue + focus) and `By agent`.
 * - `Work through` mode (`w`) turns either view into a focused one-at-a-time guided session with
 *   a left queue spine, segmented progress bar, Skip (`s`), and Next Up footer.
 * - Finished items hidden by default behind one `"Show done (n)"` control (`d`).
 * - Unified `"Later"` (Hold) action across all request kinds and unified bulk actions.
 * - Inline full Align board page view (`"Open the full board"`) with breadcrumb back link.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { MessageNotice } from "@/components/ui/message"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { CardView, describeOutcome } from "../cards/renderers"
import {
  holdCard,
  isLive,
  loadDraft,
  outcomeFromDraft,
  respond,
  type ServerCard,
  setOpenedFromChat,
  startCards,
  wasOpenedFromChat,
} from "../cards/store"
import { Icon, isOwnerTyping, useEvent, useSetting, type ViewProps } from "../sdk"
import { call } from "../sdk/runtime"
import { type AlignProposal, AlignWorkbench, type TriageBucket } from "./AlignWorkbench"
import { ObjectActionsMenu, showObjectActionToast } from "./ObjectActionsMenu"
import { desk } from "./store"
import { WindowPaneHeader, WindowStage } from "./WindowPane"

export type RequestCategory = "question" | "approval" | "proposal"

interface SeatApproval {
  session: string
  seat: string
  seat_name: string
  title?: string
  conversation_id: string
  approval_id: string
  tool: string
  description?: string
  input?: unknown
  standing: boolean
  expires_at?: string
}

interface ServerAlignProposal {
  id: string
  kind: string
  title: string
  subtitle?: string
  proposed_by: string
  created_at: string
  status: string
  revision: number
  target_ref?: string
  payload?: Record<string, unknown>
}

export interface UnifiedRequestAction {
  id: string
  label: string
  primary?: boolean
  danger?: boolean
  run: () => Promise<void>
}

export interface UnifiedRequestItem {
  id: string
  source: "card" | "seat_approval" | "align_proposal"
  category: RequestCategory
  title: string
  subtitle?: string
  agent: string
  created?: string
  ageText: string
  risk?: string
  done: boolean
  held?: boolean
  outcomeText?: string
  small?: boolean
  card?: ServerCard
  seatApproval?: SeatApproval
  proposal?: ServerAlignProposal
  actions: UnifiedRequestAction[]
}

function shortAge(iso?: string): string {
  if (!iso) return ""
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms) || ms < 0) return "now"
  const m = Math.round(ms / 60_000)
  if (m < 1) return "now"
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h`
  return `${Math.round(h / 24)}d`
}

function classifyCardCategory(c: ServerCard): RequestCategory {
  if (c.kind === "align" || c.kind === "proposal" || c.kind === "align.proposal") return "proposal"
  if (
    c.kind === "approval" ||
    c.kind === "approvals.secret" ||
    c.kind === "plan" ||
    c.source === "approvals" ||
    (c.subject ?? "").startsWith("mcp:")
  ) {
    return "approval"
  }
  return "question"
}

const HELD_KEY = "surface.requests.held"
function readHeldIds(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HELD_KEY) ?? "[]") as string[])
  } catch {
    return new Set()
  }
}
function writeHeldIds(ids: Set<string>) {
  try {
    localStorage.setItem(HELD_KEY, JSON.stringify([...ids].slice(-500)))
  } catch {
    // ignore storage errors
  }
}

export function RequestsWindow({ win, api }: ViewProps) {
  useEffect(startCards, [])
  const seatNames = (useSetting<Record<string, string>>("chat.seat_names") ?? {}) as Record<string, string>
  const [cards, setCards] = useState<ServerCard[]>([])
  const [seatApprovals, setSeatApprovals] = useState<SeatApproval[]>([])
  const [answeredSeatApprovals, setAnsweredSeatApprovals] = useState<UnifiedRequestItem[]>([])
  const [proposals, setProposals] = useState<ServerAlignProposal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState("")

  const [viewMode, setViewMode] = useState<"queue" | "agent">(win.args?.sort === "agent" ? "agent" : "queue")
  const [workThrough, setWorkThrough] = useState<boolean>(win.args?.work === true)
  const [filterKind, setFilterKind] = useState<"all" | RequestCategory>("all")
  const [showDone, setShowDone] = useState<boolean>(win.args?.done === true)
  const [selectedId, setSelectedId] = useState<string>(
    typeof win.args?.id === "string"
      ? win.args.id
      : typeof win.args?.card === "string"
        ? `card:${win.args.card}`
        : typeof win.args?.proposal === "string"
          ? `proposal:${win.args.proposal}`
          : "",
  )
  const [isMobilePage, setIsMobilePage] = useState(false)
  const [fullBoardProposalId, setFullBoardProposalId] = useState<string | null>(null)
  const [otherNote, setOtherNote] = useState("")
  const [heldIds, setHeldIds] = useState<Set<string>>(readHeldIds)

  const isAutoFromChat = win.args?.manual !== true && (win.args?.from_chat === true || wasOpenedFromChat())
  const [hadOpenOnMount, setHadOpenOnMount] = useState(false)

  useEffect(() => {
    if (typeof win.args?.id === "string" && win.args.id) setSelectedId(win.args.id)
    else if (typeof win.args?.card === "string" && win.args.card) setSelectedId(`card:${win.args.card}`)
    else if (typeof win.args?.proposal === "string" && win.args.proposal) setSelectedId(`proposal:${win.args.proposal}`)
  }, [win.args?.id, win.args?.card, win.args?.proposal])

  const loadAll = useCallback(async () => {
    try {
      const [cardsRes, seatsRes, alignRes] = await Promise.all([
        call<ServerCard[]>("GET", "/api/cards?all=1").catch(() => [] as ServerCard[]),
        call<{ approvals: SeatApproval[] }>("GET", "/api/m/chat/h/approvals").catch(() => ({
          approvals: [] as SeatApproval[],
        })),
        call<{ proposals: ServerAlignProposal[] }>("GET", "/api/m/align/proposals").catch(() => ({
          proposals: [] as ServerAlignProposal[],
        })),
      ])
      // Exclude pure non-answerable info/progress toasts unless they were explicitly held or are plans/approvals
      const relevantCards = (cardsRes ?? []).filter(
        (c) => c.kind !== "info" && c.kind !== "error" && c.kind !== "progress",
      )
      setCards(relevantCards)
      setSeatApprovals(seatsRes?.approvals ?? [])
      setProposals(alignRes?.proposals ?? [])
      setError("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load requests.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadAll()
    }, 3500)
    return () => window.clearInterval(timer)
  }, [loadAll])

  useEvent("cards.changed", () => void loadAll())
  useEvent("align.changed", () => void loadAll())

  const markHeld = useCallback(
    (req: UnifiedRequestItem) => {
      if (req.card && !req.card.status) {
        void holdCard(req.card.id).then(() => loadAll())
      }
      setHeldIds((prev) => {
        const next = new Set(prev)
        next.add(req.id)
        writeHeldIds(next)
        return next
      })
      showObjectActionToast("Held for later · stays in Requests and stops asking for attention")
    },
    [loadAll],
  )

  const buildCardActions = useCallback(
    (c: ServerCard): UnifiedRequestAction[] => {
      if (!isLive(c)) return []
      const runCard = async (label: string, fn: () => Promise<void>) => {
        setBusyId(`card:${c.id}`)
        try {
          await fn()
          showObjectActionToast(`${label} · sent to ${c.agent || c.source || "agent"}`)
          await loadAll()
        } finally {
          setBusyId("")
        }
      }
      if (c.kind === "confirm") {
        const yesLabel = typeof c.payload?.confirm_label === "string" ? c.payload.confirm_label : "Yes"
        const noLabel = typeof c.payload?.cancel_label === "string" ? c.payload.cancel_label : "No"
        return [
          {
            id: "yes",
            label: yesLabel,
            primary: true,
            danger: c.payload?.danger === true,
            run: () =>
              runCard(`Answered: ${yesLabel}`, () =>
                respond(c.id, { status: "submitted", answers: [{ questionId: "confirm", value: true }] }),
              ),
          },
          {
            id: "no",
            label: noLabel,
            run: () =>
              runCard(`Answered: ${noLabel}`, () =>
                respond(c.id, { status: "submitted", answers: [{ questionId: "confirm", value: false }] }),
              ),
          },
        ]
      }
      if (c.kind === "approval") {
        return [
          {
            id: "approve",
            label: "Approve",
            primary: true,
            run: () =>
              runCard("Approved", () =>
                respond(c.id, { status: "submitted", decisions: [{ itemId: "all", action: "approve" }] }),
              ),
          },
          {
            id: "deny",
            label: "Deny",
            danger: true,
            run: () =>
              runCard("Denied", () =>
                respond(c.id, { status: "submitted", decisions: [{ itemId: "all", action: "reject" }] }),
              ),
          },
        ]
      }
      if (c.kind === "choice" && c.payload?.multiple !== true) {
        const opts = Array.isArray(c.payload?.options) ? (c.payload.options as { id?: string; label?: string }[]) : []
        if (opts.length > 0 && opts.length <= 4) {
          return opts.map((o, idx) => {
            const val = o.id ?? o.label ?? String(idx)
            const lbl = o.label ?? val
            return {
              id: `opt-${idx}`,
              label: lbl,
              primary: idx === 0,
              run: () =>
                runCard(`Answered: ${lbl}`, () =>
                  respond(c.id, { status: "submitted", answers: [{ questionId: "choice", value: val }] }),
                ),
            }
          })
        }
      }
      const draftOutcome = outcomeFromDraft(c, loadDraft(c.id))
      if (draftOutcome) {
        return [
          {
            id: "submit-draft",
            label: "Submit answer",
            primary: true,
            run: () => runCard("Answer submitted", () => respond(c.id, draftOutcome)),
          },
        ]
      }
      return []
    },
    [loadAll],
  )

  const items = useMemo<UnifiedRequestItem[]>(() => {
    const out: UnifiedRequestItem[] = []

    // 1. Seat tool approvals
    for (const sa of seatApprovals) {
      const id = `seat:${sa.conversation_id}:${sa.approval_id}`
      const seatTitle = seatNames[sa.seat] || sa.seat_name || sa.seat
      const agent = sa.title ? `${seatTitle} · ${sa.title}` : seatTitle
      const answerSeat = async (decision: "allow" | "deny", scope: "once" | "conversation", label: string) => {
        setBusyId(id)
        try {
          await call("POST", "/api/m/chat/h/approvals/answer", {
            approvals: [{ conversation_id: sa.conversation_id, approval_id: sa.approval_id }],
            decision,
            scope,
          })
          setAnsweredSeatApprovals((prev) => [
            {
              id,
              source: "seat_approval",
              category: "approval",
              title: `Run: ${sa.tool || "tool call"}`,
              subtitle: sa.description,
              agent,
              ageText: "now",
              done: true,
              outcomeText: label,
              seatApproval: sa,
              actions: [],
            },
            ...prev.filter((x) => x.id !== id),
          ])
          showObjectActionToast(`${label} · sent to ${seatTitle}`)
          await loadAll()
        } finally {
          setBusyId("")
        }
      }
      const actions: UnifiedRequestAction[] = [
        {
          id: "approve",
          label: "Approve",
          primary: true,
          run: () => answerSeat("allow", "once", "Approved"),
        },
        {
          id: "deny",
          label: "Deny",
          danger: true,
          run: () => answerSeat("deny", "once", "Denied"),
        },
      ]
      if (sa.standing) {
        actions.push({
          id: "session",
          label: "Always allow for session",
          run: () => answerSeat("allow", "conversation", "Approved for session"),
        })
      }
      out.push({
        id,
        source: "seat_approval",
        category: "approval",
        title: `Run: ${sa.tool || "tool call"}`,
        subtitle: sa.description,
        agent,
        ageText: "live",
        risk: "medium",
        done: false,
        held: heldIds.has(id),
        small: true,
        seatApproval: sa,
        actions,
      })
    }

    // Include recently answered seat approvals in the Done list
    for (const doneSeat of answeredSeatApprovals) {
      if (!out.some((x) => x.id === doneSeat.id)) {
        out.push(doneSeat)
      }
    }

    // 2. Cards (embedded agent, outside seat MCP cards, MCP bridge approvals, Gatecrasher approvals)
    for (const c of cards) {
      const id = `card:${c.id}`
      const live = isLive(c)
      const category = classifyCardCategory(c)
      const isBridge = (c.subject ?? "").startsWith("mcp:")
      const agent = c.agent || (c.source === "agent" ? "Agent" : c.source || "App")
      const p = (c.payload ?? {}) as { question?: string; summary?: string; body?: string }
      const title =
        c.title ||
        p.question ||
        p.summary ||
        (isBridge ? "Use an app tool" : `${category.charAt(0).toUpperCase() + category.slice(1)}`)
      const subtitle = p.summary && p.summary !== title ? p.summary : p.body
      const actions = buildCardActions(c)
      const isSmall =
        live &&
        (c.kind === "confirm" ||
          (c.kind === "choice" &&
            c.payload?.multiple !== true &&
            Array.isArray(c.payload?.options) &&
            c.payload.options.length <= 4) ||
          (c.kind === "approval" && !Array.isArray(c.payload?.changes)))

      out.push({
        id,
        source: "card",
        category,
        title,
        subtitle,
        agent,
        created: c.created,
        ageText: shortAge(c.created),
        risk: c.risk,
        done: !live,
        held: heldIds.has(id) || Boolean(c.late),
        outcomeText: !live ? describeOutcome(c) || (c.status === "submitted" ? "Answered" : c.status) : undefined,
        small: isSmall,
        card: c,
        actions,
      })
    }

    // 3. Align proposals
    for (const ap of proposals) {
      const id = `proposal:${ap.id}`
      const isDone = ap.status === "approved" || ap.status === "changes_requested" || ap.status === "parked"
      const decideProposal = async (decision: "approve" | "request_changes" | "park", outcomeLabel: string) => {
        setBusyId(id)
        try {
          await call("POST", `/api/m/align/proposals/${encodeURIComponent(ap.id)}/decide`, {
            decision,
            decided_by: "owner",
          })
          showObjectActionToast(`${outcomeLabel} · ${ap.title}`)
          await loadAll()
        } finally {
          setBusyId("")
        }
      }
      const actions: UnifiedRequestAction[] = isDone
        ? []
        : [
            {
              id: "approve",
              label: "Approve as proposed",
              primary: true,
              run: () => decideProposal("approve", "Approved"),
            },
            {
              id: "changes",
              label: "Send back",
              run: () => decideProposal("request_changes", "Changes requested"),
            },
            {
              id: "park",
              label: "Park",
              run: () => decideProposal("park", "Parked"),
            },
          ]

      out.push({
        id,
        source: "align_proposal",
        category: "proposal",
        title: ap.title,
        subtitle: ap.subtitle || `${ap.kind} proposal`,
        agent: ap.proposed_by || "Planning Agent",
        created: ap.created_at,
        ageText: shortAge(ap.created_at),
        done: isDone,
        held: heldIds.has(id) || ap.status === "parked",
        outcomeText:
          ap.status === "approved"
            ? "Approved"
            : ap.status === "changes_requested"
              ? "Changes requested"
              : ap.status === "parked"
                ? "Parked"
                : undefined,
        proposal: ap,
        actions,
      })
    }

    return out.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1
      return (b.created ?? "").localeCompare(a.created ?? "")
    })
  }, [seatApprovals, answeredSeatApprovals, cards, proposals, seatNames, heldIds, buildCardActions, loadAll])

  const waitingItems = useMemo(() => items.filter((i) => !i.done), [items])
  const doneItems = useMemo(() => items.filter((i) => i.done), [items])

  useEffect(() => {
    if (waitingItems.length > 0) setHadOpenOnMount(true)
  }, [waitingItems.length])

  useEffect(() => {
    if (hadOpenOnMount && waitingItems.length === 0 && isAutoFromChat) {
      setOpenedFromChat(false)
      const timer = window.setTimeout(() => {
        void desk.close(win.id)
      }, 180)
      return () => window.clearTimeout(timer)
    }
  }, [hadOpenOnMount, waitingItems.length, isAutoFromChat, win.id])

  const filteredWaiting = useMemo(
    () => waitingItems.filter((i) => filterKind === "all" || i.category === filterKind),
    [waitingItems, filterKind],
  )
  const filteredDone = useMemo(
    () => doneItems.filter((i) => filterKind === "all" || i.category === filterKind),
    [doneItems, filterKind],
  )
  const visibleRows = useMemo(
    () => (showDone ? [...filteredWaiting, ...filteredDone] : filteredWaiting),
    [showDone, filteredWaiting, filteredDone],
  )

  const currentItem = useMemo(
    () => visibleRows.find((r) => r.id === selectedId) ?? visibleRows[0] ?? null,
    [visibleRows, selectedId],
  )

  // Keyboard shortcuts: v (switch view), w (work through), j/k (move), d (show done), s (skip in work through), 1..9 / Enter (act)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isOwnerTyping(e) || e.metaKey || e.ctrlKey || e.altKey || fullBoardProposalId) return
      // Only keys pressed in this window, and never into a field or onto a button (Enter on a
      // focused Deny must deny, not run the primary action).
      const t = e.target instanceof Element ? e.target : null
      if (!t || !rootRef.current?.contains(t)) return
      if (t.closest("input, select, textarea, button, a, [contenteditable], [role='button'], [role='menuitem']")) return
      const rows = workThrough ? waitingItems : visibleRows
      const idx = currentItem ? rows.findIndex((r) => r.id === currentItem.id) : -1
      if (e.key === "w" && waitingItems.length > 0) {
        e.preventDefault()
        setWorkThrough((v) => !v)
      } else if (e.key === "v" && !workThrough) {
        e.preventDefault()
        setViewMode((m) => (m === "queue" ? "agent" : "queue"))
      } else if (e.key === "d") {
        e.preventDefault()
        setShowDone((v) => !v)
      } else if (e.key === "j" || e.key === "ArrowDown") {
        if (rows.length === 0) return
        e.preventDefault()
        const next = rows[Math.min(idx + 1, rows.length - 1)] ?? rows[0]
        if (next) setSelectedId(next.id)
      } else if (e.key === "k" || e.key === "ArrowUp") {
        if (rows.length === 0) return
        e.preventDefault()
        const prev = rows[Math.max(idx - 1, 0)] ?? rows[0]
        if (prev) setSelectedId(prev.id)
      } else if (e.key === "s" && workThrough && rows.length > 1) {
        e.preventDefault()
        const next = rows[(idx + 1) % rows.length]
        if (next) setSelectedId(next.id)
      } else if (e.key === "Enter" && currentItem && !currentItem.done && currentItem.actions.length > 0) {
        e.preventDefault()
        const primary = currentItem.actions.find((a) => a.primary) ?? currentItem.actions[0]
        void primary?.run()
      } else if (/^[1-9]$/.test(e.key) && currentItem && !currentItem.done) {
        const act = currentItem.actions[Number(e.key) - 1]
        if (act) {
          e.preventDefault()
          void act.run()
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [workThrough, waitingItems, visibleRows, currentItem, fullBoardProposalId])

  const submitOtherNote = async (item: UnifiedRequestItem) => {
    const note = otherNote.trim()
    if (!note) return
    setBusyId(item.id)
    try {
      if (item.card) {
        await respond(item.card.id, {
          status: "submitted",
          answers: [{ questionId: "other", value: "other", note }],
        })
      } else if (item.proposal) {
        await call("POST", `/api/m/align/proposals/${encodeURIComponent(item.proposal.id)}/decide`, {
          decision: "request_changes",
          note,
          decided_by: "owner",
        })
      }
      setOtherNote("")
      showObjectActionToast(`Sent note to ${item.agent}`)
      await loadAll()
    } finally {
      setBusyId("")
    }
  }

  // Approve all: the approvals shown (filter applied), waiting and not held for later, never a
  // high-risk or dangerous one (those ask every time, one by one), after the owner confirms.
  const bulkApprovable = useMemo(
    () =>
      filteredWaiting.filter((i) => {
        if (i.category !== "approval" || i.held || i.actions.length === 0) return false
        const primary = i.actions.find((a) => a.primary) ?? i.actions[0]
        return i.risk !== "high" && i.card?.payload?.danger !== true && !primary?.danger
      }),
    [filteredWaiting],
  )
  const bulkApproveAllApprovals = async () => {
    const items = bulkApprovable
    if (items.length === 0) return
    const skipped = filteredWaiting.filter((i) => i.category === "approval").length - items.length
    const ok = await desk.confirm({
      title: `Approve ${items.length} ${items.length === 1 ? "request" : "requests"}?`,
      message:
        skipped > 0
          ? `${skipped} high-risk or held ${skipped === 1 ? "one is" : "ones are"} left to answer one by one.`
          : undefined,
      confirmLabel: "Approve all",
    })
    if (!ok) return
    let failed = 0
    for (const item of items) {
      const primary = item.actions.find((a) => a.primary) ?? item.actions[0]
      try {
        if (primary) await primary.run()
      } catch {
        failed++ // answered elsewhere, or gone: go on with the rest
      }
    }
    if (failed > 0) showObjectActionToast(`${failed} of ${items.length} could not be approved (answered elsewhere?)`)
    await loadAll()
  }

  // If the user clicked "Open the full board" on an Align proposal, render AlignWorkbench as a page inside Requests!
  if (fullBoardProposalId) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background">
        <WindowPaneHeader
          title={`Proposal Board · ${proposals.find((p) => p.id === fullBoardProposalId)?.title ?? fullBoardProposalId}`}
          icon="sparkles"
          onBack={() => setFullBoardProposalId(null)}
          onPopOut={() => void desk.open("align", { args: { proposal: fullBoardProposalId } })}
          popOutTitle="Open in Align window"
          onClose={() => setFullBoardProposalId(null)}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <AlignWorkbench
            win={{ ...win, args: { ...win.args, proposal: fullBoardProposalId } }}
            desk={desk}
            api={api}
          />
        </div>
      </div>
    )
  }

  const qCount = waitingItems.filter((i) => i.category === "question").length
  const aCount = waitingItems.filter((i) => i.category === "approval").length
  const pCount = waitingItems.filter((i) => i.category === "proposal").length

  const renderCategoryBadge = (cat: RequestCategory) => {
    const icon =
      cat === "question"
        ? "message-circle-question-mark"
        : cat === "approval"
          ? "shield-check"
          : "git-pull-request-arrow"
    const cls =
      cat === "question"
        ? "bg-chart-3/15 text-chart-3 border-chart-3/30"
        : cat === "approval"
          ? "bg-primary/15 text-primary border-primary/30"
          : "bg-chart-2/15 text-chart-2 border-chart-2/30"
    return (
      <span
        className={`grid size-5.5 shrink-0 place-items-center rounded-sm border ${cls}`}
        title={cat.charAt(0).toUpperCase() + cat.slice(1)}
      >
        <Icon name={icon} size={13} />
      </span>
    )
  }

  const renderRiskBadge = (risk?: string) => {
    if (!risk) return null
    const cls =
      risk === "high" || risk === "critical"
        ? "border-destructive/40 bg-destructive/10 text-destructive"
        : risk === "medium"
          ? "border-warning/40 bg-warning/10 text-warning"
          : "border-success/40 bg-success/10 text-success"
    return (
      <Badge variant="outline" className={`h-4.5 shrink-0 px-1.5 font-mono text-[10px] ${cls}`}>
        {risk} risk
      </Badge>
    )
  }

  const renderRequestBody = (item: UnifiedRequestItem) => {
    if (item.card) {
      return <CardView card={item.card} />
    }
    if (item.seatApproval) {
      const sa = item.seatApproval
      return (
        <div className="flex flex-col gap-3">
          <h2 className="font-semibold text-base text-foreground">{item.title}</h2>
          {sa.description && <p className="text-muted-foreground text-xs">{sa.description}</p>}
          {sa.input !== undefined && (
            <div className="rounded-md border border-border/80 bg-muted/35 p-3">
              <div className="mb-1 font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                Tool Input
              </div>
              <pre className="overflow-x-auto font-mono text-foreground text-xs whitespace-pre-wrap">
                {typeof sa.input === "string" ? sa.input : JSON.stringify(sa.input, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )
    }
    if (item.proposal) {
      const ap = item.proposal
      const p = (ap.payload ?? {}) as Partial<AlignProposal> & { triageBuckets?: TriageBucket[] }
      const buckets = Array.isArray(p.buckets) ? p.buckets : Array.isArray(p.triageBuckets) ? p.triageBuckets : []
      const triageItems = Array.isArray(p.triageItems) ? p.triageItems : []
      const activeItems = triageItems.filter((ti) => ti.disposition === "active")
      const settledItems = triageItems.filter((ti) => ti.disposition !== "active")
      const steps = Array.isArray(p.timelineSteps) ? p.timelineSteps : []
      const nodes = Array.isArray(p.archNodes) ? p.archNodes : []

      return (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-base text-foreground">{ap.title}</h2>
              {ap.subtitle && <p className="text-muted-foreground text-xs">{ap.subtitle}</p>}
            </div>
            <Button
              size="xs"
              variant="outline"
              className="gap-1 font-mono text-xs"
              onClick={() => setFullBoardProposalId(ap.id)}
            >
              <Icon name="maximize-2" size={12} />
              Open the full board
            </Button>
          </div>

          {buckets.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {buckets.map((b) => {
                const inBucket = activeItems.filter((ti) => (ti.bucketId || ti.proposedBucketId) === b.id)
                return (
                  <div key={b.id} className="flex flex-col gap-1.5 rounded-md border border-border/80 bg-card/60 p-2.5">
                    <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase">
                      <span>{b.title}</span>
                      <span className="text-muted-foreground">{inBucket.length}</span>
                    </div>
                    {inBucket.map((ti) => (
                      <div
                        key={ti.id}
                        className="truncate rounded-xs border border-border/60 bg-muted/40 px-2 py-1 text-xs"
                      >
                        {ti.title}
                      </div>
                    ))}
                  </div>
                )
              })}
            </div>
          )}

          {settledItems.length > 0 && (
            <p className="font-mono text-[11px] text-muted-foreground">
              {settledItems.length} settled item(s) hidden by default · open the full board to inspect or restore.
            </p>
          )}

          {steps.length > 0 && (
            <ol className="flex flex-col gap-1.5 rounded-md border border-border/80 bg-card/60 p-3 text-xs">
              {steps.map((s, idx) => (
                <li key={s.id} className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-chart-2">0{idx + 1}</span>
                  <span className="font-medium text-foreground">{s.title}</span>
                  {s.owner && <span className="font-mono text-[11px] text-muted-foreground">· {s.owner}</span>}
                </li>
              ))}
            </ol>
          )}

          {nodes.length > 0 && buckets.length === 0 && steps.length === 0 && (
            <div className="flex flex-wrap gap-1.5 rounded-md border border-border/80 bg-card/60 p-3">
              {nodes.map((n) => (
                <Badge key={n.id} variant="outline" className="font-mono text-xs">
                  {n.label} ({n.lane})
                </Badge>
              ))}
            </div>
          )}
        </div>
      )
    }
    return null
  }

  const renderDecisionBar = (item: UnifiedRequestItem) => {
    if (item.done) return null
    return (
      <div className="flex flex-col gap-2 border-t border-border bg-card/60 px-3.5 py-2.5">
        {item.actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {item.actions.map((act, idx) => (
              <Button
                key={act.id}
                size="xs"
                variant={act.danger ? "destructive" : act.primary ? "default" : "outline"}
                disabled={busyId === item.id}
                onClick={() => void act.run()}
                className="gap-1.5"
              >
                <span>{act.label}</span>
                <Kbd className="text-[10px]">{act.primary ? "⏎" : idx + 1}</Kbd>
              </Button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <form
            className="flex flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              void submitOtherNote(item)
            }}
          >
            <Input
              value={otherNote}
              onChange={(e) => setOtherNote(e.target.value)}
              placeholder={`Other: tell ${item.agent} something else…`}
              className="h-7 flex-1 text-xs"
            />
            {otherNote.trim() && (
              <Button type="submit" size="xs" variant="secondary" disabled={busyId === item.id}>
                Send
              </Button>
            )}
          </form>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => markHeld(item)}
            title="Held: it stays in Requests and stops asking for attention"
          >
            Later
          </Button>
        </div>
      </div>
    )
  }

  const renderItemHeader = (item: UnifiedRequestItem) => (
    <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-3.5 py-2">
      {renderCategoryBadge(item.category)}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
        <span className="font-semibold text-foreground">{item.agent}</span>
        <span>·</span>
        <span className="capitalize">{item.category}</span>
        {item.ageText && (
          <>
            <span>·</span>
            <span>{item.ageText}</span>
          </>
        )}
        {item.held && !item.done && (
          <Badge variant="outline" className="h-4 px-1 font-mono text-[9.5px]">
            held
          </Badge>
        )}
        {item.outcomeText && (
          <>
            <span>·</span>
            <span className="font-semibold text-success">{item.outcomeText}</span>
          </>
        )}
      </div>
      {renderRiskBadge(item.risk)}
      <ObjectActionsMenu
        showQuickRow
        obj={{
          kind: item.source === "align_proposal" ? "align.proposal" : "surface.request",
          id: item.proposal?.id ?? item.card?.id ?? item.id,
          title: item.title,
          subtitle: `${item.agent} · ${item.category}`,
        }}
      />
    </div>
  )

  return (
    <div ref={rootRef} tabIndex={-1} className="flex h-full min-h-0 flex-col bg-background text-xs outline-none">
      {/* Top Requests Bar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/40 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name="inbox" size={15} className="shrink-0 text-primary" />
          <span className="font-semibold text-sm tracking-tight">Requests</span>
          <Badge variant={waitingItems.length > 0 ? "default" : "secondary"} className="h-5 px-2 font-mono text-[11px]">
            {waitingItems.length > 0 ? `${waitingItems.length} waiting` : "all clear"}
          </Badge>
          {waitingItems.length > 0 && (
            <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
              {qCount} questions · {aCount} approvals · {pCount} proposals
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!workThrough && (
            <ToggleGroup
              size="sm"
              spacing={0}
              value={[viewMode]}
              onValueChange={(v: string[]) => v[0] && setViewMode(v[0] as "queue" | "agent")}
              aria-label="Requests view"
            >
              <ToggleGroupItem value="queue" className="h-6 px-2.5 font-mono text-[11px]">
                Queue
              </ToggleGroupItem>
              <ToggleGroupItem value="agent" className="h-6 px-2.5 font-mono text-[11px]">
                By agent
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          {bulkApprovable.length > 1 && !workThrough && (
            <Button
              size="xs"
              variant="outline"
              className="h-6 px-2 font-mono text-[11px]"
              onClick={() => void bulkApproveAllApprovals()}
            >
              Approve all ({bulkApprovable.length})
            </Button>
          )}
          <Button
            size="xs"
            variant={workThrough ? "secondary" : "outline"}
            className="h-6 gap-1.5 px-2.5 font-mono text-[11px]"
            disabled={waitingItems.length === 0 && !workThrough}
            onClick={() => setWorkThrough((w) => !w)}
          >
            <Icon name={workThrough ? "arrow-left" : "play"} size={11} />
            {workThrough ? (viewMode === "agent" ? "Back to By agent" : "Back to Queue") : "Work through"}
            <Kbd className="text-[10px]">w</Kbd>
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex shrink-0 items-center justify-between border-b bg-destructive/10 px-3 py-1.5">
          <MessageNotice tone="error">{error}</MessageNotice>
          <Button size="xs" variant="outline" onClick={() => void loadAll()}>
            Retry
          </Button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="grid flex-1 place-items-center">
          <Spinner />
        </div>
      ) : workThrough ? (
        /* Mode B: Work Through (One at a time) */
        (() => {
          const w = waitingItems
          const cur = w.find((r) => r.id === selectedId) ?? w[0]
          if (!cur) {
            return (
              <Empty className="flex-1">
                <EmptyHeader>
                  <EmptyTitle>Nothing is waiting on you</EmptyTitle>
                  <EmptyDescription>Questions, approvals and proposals from every agent land here.</EmptyDescription>
                </EmptyHeader>
                <Button size="xs" variant="outline" onClick={() => setWorkThrough(false)}>
                  Back to Queue
                </Button>
              </Empty>
            )
          }
          const idx = w.indexOf(cur)
          const next = w[idx + 1] ?? w[0]
          return (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Left Spine */}
              <nav
                aria-label="Queue"
                className="hidden w-12 shrink-0 flex-col items-center gap-2 border-r border-border bg-card/30 py-3 md:flex"
              >
                {w.map((r) => (
                  <Button
                    key={r.id}
                    variant={r.id === cur.id ? "secondary" : "ghost"}
                    size="icon-xs"
                    className={`size-7 ${r.id === cur.id ? "ring-1 ring-primary" : "opacity-60"}`}
                    title={`${r.agent}: ${r.title}`}
                    onClick={() => setSelectedId(r.id)}
                  >
                    {renderCategoryBadge(r.category)}
                  </Button>
                ))}
              </nav>

              {/* Guided Single Item Canvas */}
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex items-center gap-3 border-b border-border bg-card/30 px-4 py-2 font-mono text-xs">
                  <span className="font-semibold text-foreground">
                    {idx + 1} of {w.length} waiting
                  </span>
                  <div className="flex max-w-xs flex-1 items-center gap-1">
                    {w.map((r, i) => (
                      <span
                        key={r.id}
                        className={`h-1 flex-1 rounded-full ${
                          i < idx ? "bg-success" : i === idx ? "bg-primary" : "bg-secondary"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-muted-foreground">{doneItems.length} done</span>
                  <span className="flex-1" />
                  {w.length > 1 && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="gap-1 font-mono text-[11px]"
                      onClick={() => next && setSelectedId(next.id)}
                    >
                      Skip for now
                      <Kbd className="text-[10px]">s</Kbd>
                    </Button>
                  )}
                </div>

                <div className="flex min-h-0 flex-1 justify-center overflow-y-auto p-5">
                  <div className="flex w-full max-w-2xl flex-col gap-3">
                    {renderItemHeader(cur)}
                    <div className="px-1">{renderRequestBody(cur)}</div>
                  </div>
                </div>

                {renderDecisionBar(cur)}

                {next && next.id !== cur.id && (
                  <div className="flex items-center gap-2 border-t border-border/60 bg-muted/20 px-4 py-1.5 font-mono text-[11px] text-muted-foreground">
                    <span className="uppercase tracking-wider">Next</span>
                    {renderCategoryBadge(next.category)}
                    <span className="truncate">
                      {next.agent}: {next.title}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )
        })()
      ) : viewMode === "agent" ? (
        /* View C: Grouped By Agent */
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
            {visibleRows.length === 0 ? (
              <Empty className="py-12">
                <EmptyHeader>
                  <EmptyTitle>Nothing is waiting on you</EmptyTitle>
                  <EmptyDescription>Questions, approvals and proposals from every agent land here.</EmptyDescription>
                </EmptyHeader>
                {doneItems.length > 0 && (
                  <Button size="xs" variant="outline" onClick={() => setShowDone((v) => !v)}>
                    {showDone ? "Hide" : "Show"} done ({doneItems.length})
                  </Button>
                )}
              </Empty>
            ) : (
              [...new Set(visibleRows.map((r) => r.agent))].map((agentName) => {
                const agentRows = visibleRows.filter((r) => r.agent === agentName)
                const openCount = agentRows.filter((r) => !r.done).length
                return (
                  <section key={agentName} className="flex flex-col gap-2.5">
                    <header className="sticky top-0 z-10 flex items-center gap-2 bg-background/95 py-1 font-mono text-xs backdrop-blur-xs">
                      <span className="grid size-5 place-items-center rounded-sm bg-secondary font-bold text-[10px] text-chart-2">
                        {agentName[0]?.toUpperCase() ?? "A"}
                      </span>
                      <span className="font-semibold text-foreground">{agentName}</span>
                      <Badge variant={openCount > 0 ? "default" : "secondary"} className="h-4.5 px-1.5 text-[10px]">
                        {openCount > 0 ? `${openCount} waiting` : "nothing waiting"}
                      </Badge>
                      <span className="flex-1" />
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-6 font-mono text-[11px]"
                        onClick={() => void desk.open("chat")}
                      >
                        Open chat
                      </Button>
                    </header>

                    <div className="flex flex-col gap-2">
                      {agentRows.map((r) => (
                        <div
                          key={r.id}
                          onClick={() => setSelectedId(r.id)}
                          className={`flex flex-col gap-2.5 rounded-md border bg-card/75 p-3 transition-colors ${
                            r.id === currentItem?.id ? "border-primary/60" : "border-border/80"
                          } ${r.done ? "opacity-65" : ""}`}
                        >
                          {renderItemHeader(r)}
                          <div className="px-1">{renderRequestBody(r)}</div>
                          {!r.done && r.actions.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {r.actions.map((act) => (
                                <Button
                                  key={act.id}
                                  size="xs"
                                  variant={act.danger ? "destructive" : act.primary ? "default" : "outline"}
                                  disabled={busyId === r.id}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void act.run()
                                  }}
                                >
                                  {act.label}
                                </Button>
                              ))}
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  markHeld(r)
                                }}
                              >
                                Later
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )
              })
            )}

            <div className="flex items-center justify-between border-t border-border/60 pt-2 font-mono text-[11px] text-muted-foreground">
              <span>{doneItems.length} done, hidden by default</span>
              <Button size="xs" variant="ghost" onClick={() => setShowDone((v) => !v)}>
                {showDone ? "Hide" : "Show"} done ({doneItems.length})<Kbd className="ml-1 text-[10px]">d</Kbd>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* View A: Queue + Focus */
        <WindowStage
          listWidthClass="md:w-[22rem] lg:w-[24rem]"
          list={
            <div className="flex h-full min-h-0 flex-col">
              {/* Kind Filter Chips */}
              <div className="flex flex-wrap items-center gap-1 border-b border-border bg-card/30 px-2.5 py-2">
                {(
                  [
                    { id: "all", label: "All", count: waitingItems.length },
                    { id: "question", label: "Questions", count: qCount },
                    { id: "approval", label: "Approvals", count: aCount },
                    { id: "proposal", label: "Proposals", count: pCount },
                  ] as const
                ).map((f) => (
                  <Button
                    key={f.id}
                    size="xs"
                    variant={filterKind === f.id ? "secondary" : "ghost"}
                    className="h-6 gap-1 px-2 font-mono text-[11px]"
                    onClick={() => setFilterKind(f.id)}
                  >
                    <span>{f.label}</span>
                    <span className="text-muted-foreground">{f.count}</span>
                  </Button>
                ))}
              </div>

              {/* Queue Listbox */}
              <div role="listbox" aria-label="Requests" className="min-h-0 flex-1 overflow-y-auto">
                {visibleRows.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground text-xs">
                    <strong>Nothing waiting</strong>
                  </div>
                ) : (
                  visibleRows.map((r) => {
                    const selected = currentItem?.id === r.id
                    return (
                      <div
                        key={r.id}
                        role="option"
                        tabIndex={0}
                        aria-selected={selected}
                        onClick={() => {
                          setSelectedId(r.id)
                          setIsMobilePage(true)
                        }}
                        className={`flex cursor-pointer items-start gap-2.5 border-b border-border/50 px-3 py-2.5 transition-colors hover:bg-muted/35 ${
                          selected ? "bg-accent shadow-[inset_2px_0_0_var(--primary)]" : ""
                        } ${r.done ? "opacity-60" : ""}`}
                      >
                        {renderCategoryBadge(r.category)}
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="truncate font-semibold text-foreground text-xs">{r.title}</div>
                          <div className="flex flex-wrap items-center gap-1 font-mono text-[10.5px] text-muted-foreground">
                            <span className="truncate">{r.agent}</span>
                            <span>·</span>
                            <span className="capitalize">{r.category}</span>
                            {r.ageText && (
                              <>
                                <span>·</span>
                                <span>{r.ageText}</span>
                              </>
                            )}
                            {r.outcomeText && (
                              <>
                                <span>·</span>
                                <span className="text-success">{r.outcomeText}</span>
                              </>
                            )}
                          </div>
                          {r.small && !r.done && r.actions.length > 0 && (
                            <div
                              className="mt-1.5 flex flex-wrap items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {r.actions.map((act) => (
                                <Button
                                  key={act.id}
                                  size="xs"
                                  variant={act.danger ? "destructive" : act.primary ? "default" : "outline"}
                                  className="h-5.5 px-2 text-[10.5px]"
                                  disabled={busyId === r.id}
                                  onClick={() => void act.run()}
                                >
                                  {act.label}
                                </Button>
                              ))}
                            </div>
                          )}
                        </div>
                        {renderRiskBadge(r.risk)}
                      </div>
                    )
                  })
                )}
              </div>

              {/* Done Bar Footer */}
              <div className="flex shrink-0 items-center justify-between border-t border-border bg-card/30 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                <span>{doneItems.length} done, hidden by default</span>
                <Button
                  size="xs"
                  variant={showDone ? "secondary" : "ghost"}
                  className="h-6 gap-1 px-2 text-[11px]"
                  onClick={() => setShowDone((v) => !v)}
                >
                  <Icon name={showDone ? "eye-off" : "eye"} size={11} />
                  {showDone ? "Hide" : "Show"} done ({doneItems.length})<Kbd className="text-[10px]">d</Kbd>
                </Button>
              </div>
            </div>
          }
          aside={
            currentItem ? (
              <div className="flex h-full min-h-0 flex-col">
                {isMobilePage && (
                  <div className="border-b border-border px-3 py-1.5 md:hidden">
                    <Button size="xs" variant="ghost" onClick={() => setIsMobilePage(false)}>
                      <Icon name="chevron-left" size={13} />
                      Requests
                    </Button>
                  </div>
                )}
                {renderItemHeader(currentItem)}
                <div className="min-h-0 flex-1 overflow-y-auto p-4">{renderRequestBody(currentItem)}</div>
                {renderDecisionBar(currentItem)}
              </div>
            ) : (
              <Empty className="h-full">
                <EmptyHeader>
                  <EmptyTitle>Nothing is waiting on you</EmptyTitle>
                  <EmptyDescription>Questions, approvals and proposals from every agent land here.</EmptyDescription>
                </EmptyHeader>
                {doneItems.length > 0 && (
                  <Button size="xs" variant="outline" onClick={() => setShowDone((v) => !v)}>
                    {showDone ? "Hide" : "Show"} done ({doneItems.length})
                  </Button>
                )}
              </Empty>
            )
          }
          onEscape={() => {
            if (isMobilePage) {
              setIsMobilePage(false)
              return true
            }
            return false
          }}
        />
      )}
    </div>
  )
}
