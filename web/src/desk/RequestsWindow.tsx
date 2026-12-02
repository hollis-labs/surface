/** Requests owns queue state and navigation; module contributions own their domain requests. */
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { ArrivalMarker, FootLine, FootLineActions, FootLineCounts } from "@/components/ui/foot-line"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle, ItemTrailing } from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import { MessageNotice } from "@/components/ui/message"
import { MetaLine } from "@/components/ui/meta-line"
import {
  RecordHeader,
  RecordHeaderActions,
  RecordHeaderEyebrow,
  RecordHeaderFacts,
  RecordHeaderTitle,
} from "@/components/ui/record-header"
import { RiskBadge } from "@/components/ui/risk-badge"
import { SectionLabel } from "@/components/ui/section-label"
import { Sidebar, SidebarBody, SidebarFooter, SidebarLayout, SidebarToggle } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ViewHeader } from "@/components/ui/view-header"
import { OverlayRegion } from "@/components/ui/window-scope"
import { CardView, describeOutcome } from "../cards/renderers"
import {
  holdCard,
  isClaimed,
  isLive,
  type ServerCard,
  setOpenedFromChat,
  startCards,
  wasOpenedFromChat,
} from "../cards/store"
import { Icon, isOwnerTyping, useSidebarState, type ViewProps } from "../sdk"
import {
  type BoundRequestSource,
  type RequestAction,
  type RequestCategory,
  type RequestItem,
  type RequestSourceSession,
  requestAge,
} from "../sdk/requests"
import { call, getSetting, onConnection, onEvent } from "../sdk/runtime"
import { ObjectActionsMenu, showObjectActionToast } from "./ObjectActionsMenu"
import { EMPTY_ARRIVAL_STATE, reconcileRequestArrivals, revealRequestArrivals } from "./request-arrivals"
import {
  anyGate,
  bulkApprovalAction,
  type GateFilter,
  gateFacets,
  isRequestCard,
  matchesGate,
} from "./request-contract"
import { createRequestLoader } from "./request-loader"
import { useRequestSources } from "./request-sources"
import { desk } from "./store"
import { WindowPaneHeader } from "./WindowPane"

export type { RequestCategory } from "../sdk/requests"

type UnifiedRequestAction = RequestAction
interface UnifiedRequestItem extends RequestItem {
  source: string
  card?: ServerCard
  contribution?: { source: BoundRequestSource; session: RequestSourceSession }
}

function classifyCardCategory(c: ServerCard): RequestCategory {
  if (c.kind === "align" || c.kind === "proposal" || c.kind === "align.proposal") return "proposal"
  if (
    c.kind === "approval" ||
    c.kind === "approvals.secret" ||
    c.kind === "approvals.review" ||
    c.kind === "plan" ||
    c.source === "approvals" ||
    (c.subject ?? "").startsWith("mcp:")
  ) {
    return "approval"
  }
  return "question"
}

/**
 * Bounds a card to the room left in the pane it is drawn in (`data-requests-pane`): the card's
 * header and actions stay in view and its body scrolls (card-frame's `--card-max-h`). A pane
 * too short for that gives the card a usable minimum and scrolls itself.
 */
function BoundedCard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<number>()
  useEffect(() => {
    const el = ref.current
    const pane = el?.closest<HTMLElement>("[data-requests-pane]")
    if (!el || !pane) return
    const measure = () => {
      const top = el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop
      const bottom = Number.parseFloat(getComputedStyle(pane).paddingBottom) || 0
      setRoom(Math.max(280, Math.floor(pane.clientHeight - top - bottom)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={ref} style={room ? ({ "--card-max-h": `${room}px` } as CSSProperties) : undefined}>
      {children}
    </div>
  )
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

export function RequestsWindow({ win }: ViewProps) {
  useEffect(startCards, [])
  const requestSources = useRequestSources()
  const [cards, setCards] = useState<ServerCard[]>([])
  const [contributed, setContributed] = useState<Record<string, UnifiedRequestItem[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState("")

  const [viewMode, setViewMode] = useState<"queue" | "agent">(win.args?.sort === "agent" ? "agent" : "queue")
  const [workThrough, setWorkThrough] = useState<boolean>(win.args?.work === true)
  const [filterKind, setFilterKind] = useState<"all" | RequestCategory>("all")
  const [gateFilter, setGateFilter] = useState<GateFilter>(anyGate)
  const [showDone, setShowDone] = useState<boolean>(win.args?.done === true)
  const [selectedId, setSelectedId] = useState<string>(
    typeof win.args?.id === "string"
      ? win.args.id
      : typeof win.args?.card === "string"
        ? `card:${win.args.card}`
        : (requestSources.map((source) => source.select?.(win.args)).find(Boolean) ?? ""),
  )
  const sidebar = useSidebarState("requests", { open: true, sizePx: 288 })
  const [arrivalState, setArrivalState] = useState(EMPTY_ARRIVAL_STATE)
  const [expandedItem, setExpandedItem] = useState<UnifiedRequestItem | null>(null)
  const [heldIds, setHeldIds] = useState<Set<string>>(readHeldIds)

  const isAutoFromChat = win.args?.manual !== true && (win.args?.from_chat === true || wasOpenedFromChat())
  const [hadOpenOnMount, setHadOpenOnMount] = useState(false)

  useEffect(() => {
    if (typeof win.args?.id === "string" && win.args.id) setSelectedId(win.args.id)
    else if (typeof win.args?.card === "string" && win.args.card) setSelectedId(`card:${win.args.card}`)
    else {
      const selected = requestSources.map((source) => source.select?.(win.args)).find(Boolean)
      if (selected) setSelectedId(selected)
    }
  }, [win.args, requestSources])

  const loaderRef = useRef<ReturnType<typeof createRequestLoader> | null>(null)
  const loadAll = useCallback(() => loaderRef.current?.refresh() ?? Promise.resolve(), [])

  const agentTarget = requestSources.find((source) => source.agentTarget)?.agentTarget
  const hasProposals = requestSources.some((source) => source.categories.includes("proposal"))

  useEffect(() => {
    let live = true
    setContributed({})
    setExpandedItem(null)
    setLoading(true)
    const contributions = requestSources.map((source) => ({
      source,
      session: source.create({
        api: source.api,
        desk,
        getSetting,
        notify: (message) => {
          if (live) showObjectActionToast(message)
        },
      }),
    }))
    const sources = [
      {
        name: "Cards",
        load: async (signal: AbortSignal) => {
          const result = await call<ServerCard[]>("GET", "/api/cards?all=1", undefined, { signal })
          if (!signal.aborted && live)
            setCards((result ?? []).filter((card) => isRequestCard(card) && !isClaimed(card)))
        },
      },
      ...contributions.map(({ source, session }) => ({
        name: source.name,
        load: async (signal: AbortSignal) => {
          const items = await session.load(signal)
          if (!signal.aborted && live)
            setContributed((prev) => ({
              ...prev,
              [source.key]: items.map((item) => ({ ...item, source: source.key, contribution: { source, session } })),
            }))
        },
      })),
    ]
    const loader = createRequestLoader(
      sources,
      (failed) =>
        setError(
          failed.length
            ? `Could not load ${failed.map((index) => sources[index]?.name ?? "a source").join(", ")}. Available requests are shown; retry to refresh.`
            : "",
        ),
      () => setLoading(false),
    )
    loaderRef.current = loader
    const refresh = () => {
      void loader.invalidate()
    }
    const topics = new Set(["cards.changed", ...requestSources.flatMap((source) => [...source.changeTopics])])
    const cleanups = [...topics].map((topic) => onEvent(topic, refresh))
    cleanups.push(
      onConnection((up) => {
        if (up) refresh()
      }),
    )
    for (const { session } of contributions) {
      const stop = session.subscribe?.(refresh)
      if (stop) cleanups.push(stop)
    }
    void loader.refresh()
    return () => {
      live = false
      loaderRef.current = null
      loader.dispose()
      for (const stop of cleanups) stop()
      for (const { session } of contributions) session.dispose?.()
    }
  }, [requestSources])

  const actionBusy = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const runAction = useCallback(async (id: string, action: () => Promise<void>): Promise<boolean> => {
    if (actionBusy.current) return false
    actionBusy.current = true
    setBusyId(id)
    const loader = loaderRef.current
    try {
      await action()
      await loader?.invalidate()
      return true
    } catch (error) {
      if (mounted.current) setError(error instanceof Error ? error.message : "Could not submit the request. Try again.")
      return false
    } finally {
      actionBusy.current = false
      if (mounted.current) setBusyId("")
    }
  }, [])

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

  const items = useMemo<UnifiedRequestItem[]>(() => {
    const out: UnifiedRequestItem[] = []

    for (const sourceItems of Object.values(contributed)) {
      for (const item of sourceItems)
        out.push({
          ...item,
          ageText: item.ageText || requestAge(item.created),
          held: item.held || heldIds.has(item.id),
        })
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
      // CardView owns answers, validation and risk confirmation. Never bypass it.
      const actions: UnifiedRequestAction[] = []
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
        ageText: requestAge(c.created),
        risk: c.risk,
        status: c.status || "pending",
        done: !live,
        held: heldIds.has(id) || Boolean(c.late),
        outcomeText: !live ? describeOutcome(c) || (c.status === "submitted" ? "Answered" : c.status) : undefined,
        small: isSmall,
        card: c,
        actions,
      })
    }

    return out.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1
      return (b.created ?? "").localeCompare(a.created ?? "")
    })
  }, [contributed, cards, heldIds])

  const waitingItems = useMemo(() => items.filter((i) => !i.done), [items])
  const doneItems = useMemo(() => items.filter((i) => i.done), [items])

  // DR-024: hold newly arriving requests behind ArrivalMarker so the active list never jumps
  // and the selected row is never pushed down while the owner is working.
  useEffect(() => {
    const waitingIds = waitingItems.map((i) => i.id)
    setArrivalState((prev) =>
      reconcileRequestArrivals(prev, waitingIds, { loading, hasSelection: Boolean(selectedId) }),
    )
  }, [waitingItems, loading, selectedId])

  const revealArrivals = useCallback(() => {
    setArrivalState((prev) => revealRequestArrivals(prev))
  }, [])

  const visibleWaitingItems = useMemo(
    () =>
      arrivalState.heldIds.size === 0 ? waitingItems : waitingItems.filter((i) => !arrivalState.heldIds.has(i.id)),
    [waitingItems, arrivalState.heldIds],
  )
  const heldArrivalCount = arrivalState.heldIds.size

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

  // Gatecrasher approvals: their tiers, sources and kinds, for the filters (shown only when any exist).
  const gateOptions = useMemo(() => gateFacets(items.map((i) => i.card)), [items])
  const hasGate = gateOptions.tier.length + gateOptions.source.length + gateOptions.kind.length > 0
  useEffect(() => {
    if (!hasGate) setGateFilter(anyGate)
  }, [hasGate])
  const passes = useCallback(
    (i: UnifiedRequestItem) => (filterKind === "all" || i.category === filterKind) && matchesGate(i.card, gateFilter),
    [filterKind, gateFilter],
  )
  const filteredWaiting = useMemo(() => visibleWaitingItems.filter(passes), [visibleWaitingItems, passes])
  const filteredDone = useMemo(() => doneItems.filter(passes), [doneItems, passes])
  const visibleRows = useMemo(
    () => (showDone ? [...filteredWaiting, ...filteredDone] : filteredWaiting),
    [showDone, filteredWaiting, filteredDone],
  )

  const previousOrder = useRef<string[]>([])
  useEffect(() => {
    const remaining = visibleWaitingItems.map((item) => item.id)
    const selected = items.find((item) => item.id === selectedId)
    if (!selectedId || !selected || (workThrough && selected.done)) {
      const previous = previousOrder.current
      const index = previous.indexOf(selectedId)
      const next = previous.slice(index + 1).find((id) => remaining.includes(id)) ?? remaining[0]
      if (next) setSelectedId(next)
    }
    previousOrder.current = remaining
  }, [items, visibleWaitingItems, selectedId, workThrough])

  const currentItem = useMemo(
    () => visibleRows.find((r) => r.id === selectedId) ?? visibleRows[0] ?? null,
    [visibleRows, selectedId],
  )

  // Keyboard shortcuts: v (switch view), w (work through), j/k (move), d (show done), s (skip in work through), 1..9 / Enter (act)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isOwnerTyping(e) || e.metaKey || e.ctrlKey || e.altKey || expandedItem) return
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
        if (primary) void runAction(currentItem.id, primary.run)
      } else if (/^[1-9]$/.test(e.key) && currentItem && !currentItem.done) {
        const act = currentItem.actions[Number(e.key) - 1]
        if (act) {
          e.preventDefault()
          void runAction(currentItem.id, act.run)
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [workThrough, waitingItems, visibleRows, currentItem, expandedItem, runAction])

  // Approve all: the approvals shown (filter applied), waiting and not held for later, never a
  // high-risk or dangerous one, a review batch or a critical Gatecrasher approval (those ask
  // every time, one by one), after the owner confirms.
  const bulkApprovable = useMemo(() => filteredWaiting.filter((item) => bulkApprovalAction(item)), [filteredWaiting])
  const bulkApproveAllApprovals = async () => {
    const items = bulkApprovable
    if (items.length === 0) return
    const skipped = filteredWaiting.filter((i) => i.category === "approval").length - items.length
    const ok = await desk.confirm({
      title: `Approve ${items.length} ${items.length === 1 ? "request" : "requests"}?`,
      message:
        skipped > 0
          ? `${skipped} high-risk, critical, review-batch or held ${skipped === 1 ? "one is" : "ones are"} left to answer one by one.`
          : undefined,
      confirmLabel: "Approve all",
    })
    if (!ok) return
    let failed = 0
    for (const item of items) {
      const action = bulkApprovalAction(item)
      if (action && !(await runAction(item.id, action.run))) failed++
    }
    if (failed > 0) showObjectActionToast(`${failed} of ${items.length} could not be approved (answered elsewhere?)`)
    await loadAll()
  }

  if (expandedItem?.expanded && expandedItem.contribution?.session.Expanded) {
    const { expanded, contribution } = expandedItem
    const Expanded = expandedItem.contribution.session.Expanded
    const target = expanded.target
    return (
      <div className="flex h-full min-h-0 flex-col bg-background">
        <WindowPaneHeader
          title={expanded.title}
          icon={expanded.icon}
          onBack={() => setExpandedItem(null)}
          onClose={() => setExpandedItem(null)}
          onPopOut={target ? () => void desk.open(target.view, target.options) : undefined}
          popOutTitle={target?.label}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <Expanded item={expandedItem} win={win} desk={desk} api={contribution.source.api} />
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
    return (
      <RiskBadge
        size="xs"
        level={risk === "high" || risk === "critical" ? "high" : risk === "medium" ? "medium" : "low"}
      />
    )
  }

  const expandRequest = (item: UnifiedRequestItem) => {
    if (item.expanded && item.contribution?.session.Expanded) setExpandedItem(item)
    else if (item.expanded?.target) void desk.open(item.expanded.target.view, item.expanded.target.options)
  }

  const renderRequestBody = (item: UnifiedRequestItem) => {
    if (item.card) {
      return (
        <BoundedCard>
          <CardView card={item.card} />
        </BoundedCard>
      )
    }
    if (item.contribution) {
      const Renderer = item.contribution.session.Renderer
      return (
        <Renderer
          item={item}
          busy={busyId === item.id}
          expand={() => expandRequest(item)}
          run={(action) => runAction(item.id, action)}
        />
      )
    }
    return null
  }

  const renderDecisionBar = (item: UnifiedRequestItem) => {
    if (item.done || item.card) return null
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
                onClick={() => void runAction(item.id, act.run)}
                className="gap-1.5"
              >
                <span>{act.label}</span>
                <Kbd size="xs">{act.primary ? "⏎" : idx + 1}</Kbd>
              </Button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {item.contribution?.session.Controls &&
            (() => {
              const Controls = item.contribution.session.Controls
              return (
                <Controls
                  item={item}
                  busy={busyId === item.id}
                  expand={() => expandRequest(item)}
                  run={(action) => runAction(item.id, action)}
                />
              )
            })()}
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
    <RecordHeader>
      <RecordHeaderEyebrow>
        {renderCategoryBadge(item.category)}
        <span className="font-medium text-foreground">{item.agent}</span>
        <span className="capitalize">{item.category}</span>
        {item.ageText && <span>· {item.ageText}</span>}
        {item.held && !item.done && (
          <Badge size="xs" tone="neutral">
            held
          </Badge>
        )}
        {item.outcomeText && (
          <Badge size="xs" tone="success">
            {item.outcomeText}
          </Badge>
        )}
        <RecordHeaderActions>
          {renderRiskBadge(item.risk)}
          <ObjectActionsMenu
            showQuickRow
            obj={{
              ...item.ref,
              kind: item.ref?.kind ?? "surface.request",
              id: item.ref?.id ?? item.card?.id ?? item.id,
              title: item.title,
              subtitle: `${item.agent} · ${item.category}`,
            }}
          />
        </RecordHeaderActions>
      </RecordHeaderEyebrow>
      <RecordHeaderTitle compact>{item.title}</RecordHeaderTitle>
      {item.subtitle && (
        <RecordHeaderFacts>
          <span className="truncate">{item.subtitle}</span>
        </RecordHeaderFacts>
      )}
    </RecordHeader>
  )

  const requestDetail = currentItem ? (
    <div className="flex h-full min-h-0 flex-col">
      {renderItemHeader(currentItem)}
      <div data-requests-pane className="min-h-0 flex-1 overflow-y-auto p-4">
        {renderRequestBody(currentItem)}
      </div>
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

  const headerSummary =
    waitingItems.length > 0
      ? `${waitingItems.length} waiting · ${qCount} questions · ${aCount} approvals${hasProposals ? ` · ${pCount} proposals` : ""}`
      : loading
        ? "Loading"
        : error
          ? "Unavailable"
          : "All clear"

  return (
    <div ref={rootRef} tabIndex={-1} className="flex h-full min-h-0 flex-col bg-background type-chrome outline-none">
      <ViewHeader
        compact
        leading={
          !workThrough && viewMode === "queue" ? (
            <SidebarToggle open={sidebar.open} onToggle={sidebar.toggle} shortcut="⌘B" />
          ) : undefined
        }
        title="Requests"
        summary={headerSummary}
        viewSwitch={
          !workThrough ? (
            <ToggleGroup
              size="sm"
              spacing={0}
              value={[viewMode]}
              onValueChange={(v: string[]) => v[0] && setViewMode(v[0] as "queue" | "agent")}
              aria-label="Requests view"
            >
              <ToggleGroupItem value="queue">Queue</ToggleGroupItem>
              <ToggleGroupItem value="agent">By agent</ToggleGroupItem>
            </ToggleGroup>
          ) : undefined
        }
        primaryAction={{
          id: "work-through",
          label: workThrough ? (viewMode === "agent" ? "Back to By agent" : "Back to Queue") : "Work through",
          icon: <Icon name={workThrough ? "arrow-left" : "play"} size={14} />,
          disabled: waitingItems.length === 0 && !workThrough,
          onSelect: () => setWorkThrough((w) => !w),
        }}
        actions={
          bulkApprovable.length > 1 && !workThrough
            ? [
                {
                  id: "approve-all",
                  label: `Approve all (${bulkApprovable.length})`,
                  icon: <Icon name="check" size={14} />,
                  onSelect: () => void bulkApproveAllApprovals(),
                },
              ]
            : []
        }
      />

      {error && (
        <div className="flex shrink-0 items-center justify-between border-b bg-destructive/10 px-3 py-1.5">
          <MessageNotice tone="error" role="alert">
            {error}
          </MessageNotice>
          <Button size="xs" variant="outline" onClick={() => void loadAll()}>
            Retry
          </Button>
        </div>
      )}

      <OverlayRegion className="flex min-h-0 flex-1 flex-col">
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
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <div className="flex items-center gap-3 border-b border-border bg-card/30 px-4 py-2 type-chrome">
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
                        className="gap-1 "
                        onClick={() => next && setSelectedId(next.id)}
                      >
                        Skip for now
                        <Kbd size="xs">s</Kbd>
                      </Button>
                    )}
                  </div>

                  <div data-requests-pane className="flex min-h-0 flex-1 justify-center overflow-y-auto p-5">
                    <div className="flex w-full min-w-0 max-w-2xl flex-col gap-3">
                      {renderItemHeader(cur)}
                      <div className="px-1">{renderRequestBody(cur)}</div>
                    </div>
                  </div>

                  {renderDecisionBar(cur)}

                  {next && next.id !== cur.id && (
                    <div className="flex items-center gap-2 border-t border-border/60 bg-muted/20 px-4 py-1.5 type-label text-muted-foreground">
                      <div>
                        <SectionLabel>Next</SectionLabel>
                      </div>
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
          <div data-requests-pane className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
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
                      <header className="sticky top-0 z-10 flex items-center gap-2 bg-background/95 py-1 type-chrome backdrop-blur-xs">
                        <span className="grid size-5 place-items-center rounded-sm bg-secondary type-label text-chart-2">
                          {agentName[0]?.toUpperCase() ?? "A"}
                        </span>
                        <span className="font-semibold text-foreground">{agentName}</span>
                        <Badge size="xs" variant={openCount > 0 ? "default" : "secondary"}>
                          {openCount > 0 ? `${openCount} waiting` : "nothing waiting"}
                        </Badge>
                        <span className="flex-1" />
                        {agentTarget && (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => void desk.open(agentTarget.view, agentTarget.options)}
                          >
                            {agentTarget.label}
                          </Button>
                        )}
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
                                      void runAction(r.id, act.run)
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

              <div className="flex items-center justify-between border-t border-border/60 pt-2 type-label text-muted-foreground">
                <span>{doneItems.length} done, hidden by default</span>
                <Button size="xs" variant="ghost" onClick={() => setShowDone((v) => !v)}>
                  {showDone ? "Hide" : "Show"} done ({doneItems.length})
                  <Kbd size="xs" className="ml-1 ">
                    d
                  </Kbd>
                </Button>
              </div>
            </div>
          </div>
        ) : (
          /* View A: Queue + Focus (DR-018 resizable Sidebar + DR-024 ArrivalMarker + G4 FootLine + G9 Item rows) */
          <SidebarLayout
            side="left"
            width="lg"
            open={sidebar.open}
            onOpenChange={sidebar.setOpen}
            sizePx={sidebar.sizePx}
            onSizeChange={sidebar.setSizePx}
            narrow="stack"
            narrowBelow={768}
            sidebarTitle="Requests"
            backLabel="Requests"
            shortcut
            sidebar={
              <Sidebar label="Requests queue">
                {/* Kind Filter Chips */}
                <div className="flex flex-wrap items-center gap-1 border-b border-sidebar-border px-2.5 py-2">
                  {(
                    [
                      { id: "all", label: "All", count: visibleWaitingItems.length },
                      { id: "question", label: "Questions", count: qCount },
                      { id: "approval", label: "Approvals", count: aCount },
                      { id: "proposal", label: "Proposals", count: pCount },
                    ] as const
                  )
                    // Offer contributed categories even when their source is currently empty.
                    .filter((f) => f.id !== "proposal" || hasProposals)
                    .map((f) => (
                      <Button
                        key={f.id}
                        size="xs"
                        variant={filterKind === f.id ? "secondary" : "ghost"}
                        onClick={() => setFilterKind(f.id)}
                      >
                        <span>{f.label}</span>
                        <span className="text-muted-foreground tabular-nums">{f.count}</span>
                      </Button>
                    ))}
                </div>

                {/* Gatecrasher approvals: by tier, source and kind, only when there are any */}
                {hasGate && (
                  <fieldset
                    className="flex flex-col gap-1 border-b border-sidebar-border px-2.5 py-2"
                    aria-label="Gatecrasher approvals"
                  >
                    {(
                      [
                        { key: "tier", label: "Tier" },
                        { key: "source", label: "Source" },
                        { key: "kind", label: "Kind" },
                      ] as const
                    ).map(
                      (facet) =>
                        gateOptions[facet.key].length > 0 && (
                          <div key={facet.key} className="flex flex-wrap items-center gap-1">
                            <span className="w-12 type-label text-muted-foreground">{facet.label}</span>
                            <Button
                              size="xs"
                              variant={gateFilter[facet.key] === "" ? "secondary" : "ghost"}
                              onClick={() => setGateFilter((f) => ({ ...f, [facet.key]: "" }))}
                            >
                              Any
                            </Button>
                            {gateOptions[facet.key].map((v) => (
                              <Button
                                key={v}
                                size="xs"
                                variant={gateFilter[facet.key] === v ? "secondary" : "ghost"}
                                aria-pressed={gateFilter[facet.key] === v}
                                onClick={() => setGateFilter((f) => ({ ...f, [facet.key]: v }))}
                              >
                                {v}
                              </Button>
                            ))}
                          </div>
                        ),
                    )}
                  </fieldset>
                )}

                {/* Queue Listbox */}
                <SidebarBody role="listbox" aria-label="Requests">
                  {visibleRows.length === 0 ? (
                    <div className="py-12 text-center type-chrome text-muted-foreground">
                      <strong>Nothing waiting</strong>
                    </div>
                  ) : (
                    <ItemGroup density="dense">
                      {visibleRows.map((r) => {
                        const selected = currentItem?.id === r.id
                        const metaParts = [
                          r.agent,
                          r.category.charAt(0).toUpperCase() + r.category.slice(1),
                          r.outcomeText,
                        ].filter(Boolean) as string[]
                        return (
                          <Item
                            key={r.id}
                            role="option"
                            tabIndex={0}
                            aria-selected={selected}
                            selected={selected}
                            onClick={() => {
                              setSelectedId(r.id)
                              if (window.innerWidth < 768) sidebar.setOpen(false)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault()
                                setSelectedId(r.id)
                              }
                            }}
                            className={r.done ? "opacity-60" : undefined}
                          >
                            <ItemMedia variant="icon">
                              <Badge
                                bare
                                tone={
                                  r.done
                                    ? "success"
                                    : r.risk === "high" || r.risk === "critical"
                                      ? "destructive"
                                      : r.held
                                        ? "neutral"
                                        : "attention"
                                }
                                aria-hidden="true"
                              />
                            </ItemMedia>
                            <ItemContent>
                              <ItemTitle>{r.title}</ItemTitle>
                              <ItemDescription>
                                <MetaLine items={metaParts} />
                              </ItemDescription>
                              {r.small && !r.done && r.actions.length > 0 && (
                                <div
                                  className="mt-1 flex flex-wrap items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {r.actions.map((act) => (
                                    <Button
                                      key={act.id}
                                      size="xs"
                                      variant={act.danger ? "destructive" : act.primary ? "default" : "outline"}
                                      disabled={busyId === r.id}
                                      onClick={() => void runAction(r.id, act.run)}
                                    >
                                      {act.label}
                                    </Button>
                                  ))}
                                </div>
                              )}
                            </ItemContent>
                            <ItemTrailing>{renderRiskBadge(r.risk) ?? r.ageText}</ItemTrailing>
                          </Item>
                        )
                      })}
                    </ItemGroup>
                  )}
                </SidebarBody>

                {/* Held arrivals + Pinned FootLine */}
                <SidebarFooter>
                  <ArrivalMarker
                    count={heldArrivalCount}
                    message="came in while you were working"
                    onReveal={revealArrivals}
                  />
                  <FootLine variant="pane">
                    <FootLineCounts>
                      <span>
                        {doneItems.length} done{showDone ? "" : " · hidden"}
                      </span>
                    </FootLineCounts>
                    <FootLineActions>
                      <Button
                        size="xs"
                        variant={showDone ? "secondary" : "ghost"}
                        onClick={() => setShowDone((v) => !v)}
                      >
                        {showDone ? "Hide" : "Show"} done
                        <Kbd size="xs">d</Kbd>
                      </Button>
                    </FootLineActions>
                  </FootLine>
                </SidebarFooter>
              </Sidebar>
            }
          >
            {requestDetail}
          </SidebarLayout>
        )}
      </OverlayRegion>
    </div>
  )
}
