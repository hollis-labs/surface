/** Requests owns queue state and navigation; module contributions own their domain requests. */
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooterTarget, CardHeader, CardLead, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { ArrivalMarker, FootLine, FootLineActions, FootLineCounts } from "@/components/ui/foot-line"
import { IconButton } from "@/components/ui/icon-button"
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle, ItemTrailing } from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import { MessageNotice } from "@/components/ui/message"
import { RiskBadge } from "@/components/ui/risk-badge"
import { SectionLabel } from "@/components/ui/section-label"
import { Sidebar, SidebarBody, SidebarFooter, SidebarLayout, SidebarToggle } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { Text } from "@/components/ui/text"
import { Timeline, TimelineGroup, TimelineItem } from "@/components/ui/timeline"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ViewHeader } from "@/components/ui/view-header"
import { OverlayRegion } from "@/components/ui/window-scope"
import { CardView, describeOutcome } from "../cards/renderers"
import {
  holdCard,
  isClaimed,
  isLive,
  lateOpen,
  loadDraft,
  respond,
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
import { setSettled, useSettlement } from "./settlement"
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

// A queue has one fixed footer. By-agent cards each keep their own sticky footer.
function RequestDecision({
  children,
  actions,
  dock,
}: {
  children: ReactNode
  actions: ReactNode
  dock?: HTMLElement | null
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const footer = (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-3 py-2">
      {actions}
      <div
        ref={setTarget}
        className="min-w-0 max-w-full empty:hidden [&>[data-slot=card-footer]]:border-0 [&>[data-slot=card-footer]]:p-0"
      />
    </div>
  )
  return (
    <CardFooterTarget.Provider value={target}>
      {children}
      {dock ? createPortal(footer, dock) : footer}
    </CardFooterTarget.Provider>
  )
}

export function RequestsWindow({ win }: ViewProps) {
  useEffect(startCards, [])
  const { subjects: settled, ready: settlementReady } = useSettlement()
  const [settledOnly, setSettledOnly] = useState(false)
  const requestSources = useRequestSources()
  const [cards, setCards] = useState<ServerCard[]>([])
  const [contributed, setContributed] = useState<Record<string, UnifiedRequestItem[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState("")

  const [viewMode, setViewMode] = useState<"queue" | "agent">(win.args?.sort === "agent" ? "agent" : "queue")
  const [workThrough, setWorkThrough] = useState<boolean>(win.args?.work === true)
  const [filterKind, setFilterKind] = useState<"all" | RequestCategory>("all")
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [footerTarget, setFooterTarget] = useState<HTMLFieldSetElement | null>(null)
  const [gateFilter, setGateFilter] = useState<GateFilter>(anyGate)
  const [showDone, setShowDone] = useState<boolean>(win.args?.done === true)
  const [selectedId, setSelectedId] = useState<string>(
    typeof win.args?.id === "string"
      ? win.args.id
      : typeof win.args?.card === "string"
        ? `card:${win.args.card}`
        : (requestSources.map((source) => source.select?.(win.args)).find(Boolean) ?? ""),
  )
  const sidebar = useSidebarState("requests", { open: true, sizePx: 312 })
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
          if (!signal.aborted && live) setCards((result ?? []).filter((card) => isRequestCard(card)))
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

  const rootRef = useRef<HTMLDivElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const lastFocus = useRef<HTMLElement | null>(null)
  const actionOrigin = useRef<HTMLElement | null>(null)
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
    actionOrigin.current = document.activeElement === lastFocus.current ? lastFocus.current : null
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
    async (req: UnifiedRequestItem) => {
      const card = req.card
      if (card && !card.status) {
        const ok = await runAction(req.id, () => holdCard(card.id))
        if (!ok) return
      }
      setHeldIds((prev) => {
        const next = new Set(prev)
        next.add(req.id)
        writeHeldIds(next)
        return next
      })
      showObjectActionToast("Held for later · stays in Requests and stops asking for attention")
    },
    [runAction],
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
      return a.done
        ? (b.created ?? "").localeCompare(a.created ?? "")
        : (a.created ?? "").localeCompare(b.created ?? "")
    })
  }, [contributed, cards, heldIds])

  const available = useMemo(
    () => (!settlementReady ? [] : items.filter((i) => !settled.has(i.id) && !(i.card && isClaimed(i.card)))),
    [items, settled, settlementReady],
  )
  const waitingItems = useMemo(() => available.filter((i) => !i.done), [available])
  const doneItems = useMemo(() => available.filter((i) => i.done), [available])

  // DR-024: hold newly arriving requests behind ArrivalMarker so the active list never jumps
  // and the selected row is never pushed down while the owner is working.
  // Place recovered items before the queue becomes interactive. A passive effect
  // briefly exposes a normal row whose first click loses selection when it moves.
  useLayoutEffect(() => {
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

  useEffect(() => {
    if (waitingItems.length > 0) setHadOpenOnMount(true)
  }, [waitingItems.length])

  useEffect(() => {
    if (!settledOnly && hadOpenOnMount && waitingItems.length === 0 && isAutoFromChat) {
      setOpenedFromChat(false)
      const timer = window.setTimeout(() => {
        void desk.close(win.id)
      }, 180)
      return () => window.clearTimeout(timer)
    }
  }, [settledOnly, hadOpenOnMount, waitingItems.length, isAutoFromChat, win.id])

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
    () =>
      settledOnly
        ? items.filter((i) => settled.has(i.id) && passes(i))
        : showDone
          ? [...filteredWaiting, ...filteredDone]
          : filteredWaiting,
    [settledOnly, items, settled, passes, showDone, filteredWaiting, filteredDone],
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

  const activeRows = workThrough ? filteredWaiting : visibleRows
  const activeItem = activeRows.find((row) => row.id === selectedId) ?? activeRows[0]
  const heldArrivals = settledOnly ? [] : waitingItems.filter((row) => arrivalState.heldIds.has(row.id) && passes(row))
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [narrow, setNarrow] = useState(false)
  const detailRef = useRef<HTMLElement>(null)
  const queueRef = useRef<HTMLDivElement>(null)
  // A decision can disable its trigger before its response arrives. Keep the
  // intent only until the user focuses something else, including another pane.
  useEffect(() => {
    const track = (event: FocusEvent) => {
      const node = event.target
      lastFocus.current = node instanceof HTMLElement && rootRef.current?.contains(node) ? node : null
      actionOrigin.current = null
    }
    document.addEventListener("focusin", track)
    return () => document.removeEventListener("focusin", track)
  }, [])
  // Check after each commit. A source refresh, view change or resize can
  // replace the focused node without changing the selection.
  useLayoutEffect(() => {
    const root = rootRef.current
    const previous = lastFocus.current
    if (!root || !win.focused) {
      lastFocus.current = null
      actionOrigin.current = null
      return
    }
    if (!previous || busyId || actionBusy.current) return
    const fromAction = previous === actionOrigin.current
    actionOrigin.current = null
    const active = root.ownerDocument.activeElement
    if (active !== root.ownerDocument.body && active !== previous) return
    if (fromAction && retryRef.current) {
      retryRef.current.focus()
      return
    }
    // A refresh can remove Retry or the last item. Crossing the queue
    // breakpoint remounts both panes, including the focused option.
    if (active === previous || (previous.isConnected && !fromAction)) return
    const row = previous.dataset.requestId
      ? root.querySelector<HTMLElement>(`[data-request-id="${CSS.escape(previous.dataset.requestId)}"]`)
      : null
    const target = row ?? detailRef.current ?? queueRef.current ?? root
    target.focus()
  })
  useEffect(() => {
    const el = rootRef.current
    if (!el || expandedItem) return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width <= 760))
    observer.observe(el)
    return () => observer.disconnect()
  }, [expandedItem])
  // Keyboard shortcuts: v (switch view), w (work through), j/k (move), d (show done), s (skip in work through), 1..9 / Enter (act)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isOwnerTyping(e) || e.metaKey || e.ctrlKey || e.altKey || expandedItem) return
      // Only keys pressed in this window, and never into a field or onto a button (Enter on a
      // focused Deny must deny, not run the primary action).
      const t = e.target instanceof Element ? e.target : null
      if (!t || !rootRef.current?.contains(t)) return
      const option = t.closest<HTMLElement>("[role=option]")
      if (option && ["ArrowDown", "ArrowUp", "j", "k"].includes(e.key)) {
        const options = Array.from(
          option.closest("[role=listbox]")?.querySelectorAll<HTMLElement>("[role=option]") ?? [],
        )
        const direction = e.key === "ArrowDown" || e.key === "j" ? 1 : -1
        const target = options[options.indexOf(option) + direction]
        e.preventDefault()
        if (target) {
          target.focus()
          setSelectedId(target.dataset.requestId ?? selectedId)
        }
        return
      }
      if (t.closest("input, select, textarea, button, a, [contenteditable], [role='button'], [role='menuitem']")) return
      const rows = activeRows
      const currentItem = activeItem
      const idx = currentItem ? rows.indexOf(currentItem) : -1
      if (e.key === "w" && waitingItems.length > 0) {
        e.preventDefault()
        setSettledOnly(false)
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
  }, [workThrough, waitingItems, activeRows, activeItem, expandedItem, runAction, selectedId])

  // Approve all: the approvals shown (filter applied), waiting and not held for later, never a
  // high-risk or dangerous one, a review batch or a critical Gatecrasher approval (those ask
  // every time, one by one), after the owner confirms.
  const bulkApprovable = useMemo(
    () => (settledOnly ? [] : filteredWaiting.filter((item) => bulkApprovalAction(item))),
    [settledOnly, filteredWaiting],
  )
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

  const kinds = [
    { id: "all", label: "All" },
    { id: "question", label: "Questions" },
    { id: "approval", label: "Approvals" },
    { id: "proposal", label: "Proposals" },
  ] as const
  const categoryIcon = (category: RequestCategory) => (
    <Icon
      name={
        category === "approval"
          ? "shield-check"
          : category === "proposal"
            ? "list-checks"
            : "message-circle-question-mark"
      }
      size={16}
    />
  )
  const kindLabel = (item: UnifiedRequestItem) => item.category.charAt(0).toUpperCase() + item.category.slice(1)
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
      return <CardView card={item.card} dismissInFooter />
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

  const contributedAction = (item: UnifiedRequestItem, action: RequestAction) => (
    <Button
      key={action.id}
      size="xs"
      variant={action.danger ? "destructive" : action.primary ? "default" : "outline"}
      disabled={busyId === item.id}
      onClick={() => void runAction(item.id, action.run)}
    >
      <span>{action.label}</span>
      <Kbd size="xs">{action.primary ? "⏎" : item.actions.indexOf(action) + 1}</Kbd>
    </Button>
  )

  const settleAction = (item: UnifiedRequestItem) => (
    <Button
      size="xs"
      variant="ghost"
      disabled={Boolean(busyId)}
      onClick={() => void runAction(item.id, () => setSettled(item.id, !settled.has(item.id)))}
    >
      {settled.has(item.id) ? "Restore to list" : "Settle"}
    </Button>
  )

  const menuFor = (item: UnifiedRequestItem) => (
    <ObjectActionsMenu
      obj={{
        ...item.ref,
        kind: item.ref?.kind ?? "surface.request",
        id: item.ref?.id ?? item.card?.id ?? item.id,
        title: item.title,
        subtitle: `${item.agent} · ${item.category}`,
      }}
    />
  )

  const decision = (item: UnifiedRequestItem) =>
    item.card ? (
      renderRequestBody(item)
    ) : (
      <Card>
        <CardHeader>
          <div className="flex min-w-0 items-center gap-2.5">
            <CardLead>{categoryIcon(item.category)}</CardLead>
            <div className="min-w-0 flex-1">
              <CardTitle>{item.title}</CardTitle>
              <Text variant="label" tone="muted">
                {kindLabel(item)} · {item.agent}
              </Text>
            </div>
            {renderRiskBadge(item.risk)}
          </div>
        </CardHeader>
        <CardContent className="min-w-0">
          {item.subtitle && (
            <Text as="p" className="mb-2">
              {item.subtitle}
            </Text>
          )}
          {renderRequestBody(item)}
        </CardContent>
      </Card>
    )

  const requestDecision = (item: UnifiedRequestItem, dock?: HTMLElement | null) => {
    const card = item.card
    const actions = !card && !item.done ? item.actions : []
    const primary = actions.find((action) => action.primary) ?? actions[0]
    const Controls = !item.done && item.contribution?.session.Controls
    return (
      <RequestDecision
        key={item.id}
        dock={dock}
        actions={
          <>
            {Controls && (
              <Controls
                item={item}
                busy={busyId === item.id}
                expand={() => expandRequest(item)}
                run={(action) => runAction(item.id, action)}
              />
            )}
            {!item.done && (!card || !item.held) && (
              <Button size="xs" variant="ghost" disabled={Boolean(busyId)} onClick={() => void markHeld(item)}>
                Later
              </Button>
            )}
            {card && lateOpen(card) && (
              <Button
                size="xs"
                variant="ghost"
                disabled={Boolean(busyId)}
                onClick={() => void runAction(item.id, () => respond(card.id, { status: "canceled" }))}
              >
                Dismiss
              </Button>
            )}
            {actions
              .filter((action) => action !== primary)
              .reverse()
              .map((action) => contributedAction(item, action))}
            <div className="flex items-center gap-2">
              {settleAction(item)}
              {primary && contributedAction(item, primary)}
            </div>
          </>
        }
      >
        {decision(item)}
      </RequestDecision>
    )
  }

  const selectRow = (item: UnifiedRequestItem) => {
    if (arrivalState.heldIds.has(item.id)) revealArrivals()
    setSelectedId(item.id)
    if (narrow) {
      detailRef.current?.focus({ preventScroll: true })
      detailRef.current?.scrollIntoView({ block: "start" })
    }
  }

  const row = (item: UnifiedRequestItem) => {
    const selected = activeItem?.id === item.id
    const hasDraft =
      item.card &&
      !item.done &&
      Object.values(loadDraft(item.card.id) ?? {}).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)))
    return (
      <div key={item.id}>
        <Item
          as="button"
          role="option"
          data-request-id={item.id}
          aria-selected={selected}
          selected={selected}
          size="dense"
          onClick={() => selectRow(item)}
        >
          <ItemMedia variant="icon">{categoryIcon(item.category)}</ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle title={item.title}>{item.title}</ItemTitle>
            <Text variant="label" tone="muted">
              {[
                kindLabel(item),
                item.agent,
                item.held && !item.done ? "held" : "",
                item.outcomeText,
                hasDraft ? "Draft, not sent" : "",
              ]
                .filter(Boolean)
                .join(" · ")}{" "}
              {renderRiskBadge(item.risk)}
            </Text>
          </ItemContent>
          <ItemTrailing>{item.ageText}</ItemTrailing>
        </Item>
        {item.small && !item.done && item.actions.length > 0 && (
          <div className="mb-1 ml-11 flex flex-wrap gap-1">
            {item.actions.map((action) => (
              <Button
                key={action.id}
                size="xs"
                variant="outline"
                disabled={Boolean(busyId)}
                onClick={() => void runAction(item.id, action.run)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    )
  }

  const doneToggle = (
    <Button size="xs" variant="ghost" aria-pressed={showDone} onClick={() => setShowDone((v) => !v)}>
      {showDone ? "Hide done" : "Show done"}
    </Button>
  )
  const queue = (
    <Sidebar label="Requests queue">
      <div ref={queueRef} tabIndex={-1} className="px-4 pt-3 pb-1">
        <Text variant="label" tone="muted">
          Longest waiting first
        </Text>
      </div>
      <SidebarBody>
        {visibleRows.length ? (
          <ItemGroup role="listbox" aria-label="Requests" density="dense">
            {visibleRows.map(row)}
          </ItemGroup>
        ) : (
          <Text variant="label" tone="muted" className="m-3">
            Nothing waiting
          </Text>
        )}
      </SidebarBody>
      <SidebarFooter>
        <ArrivalMarker
          count={heldArrivals.length}
          message="came in while you were answering"
          onReveal={revealArrivals}
        />
        {heldArrivals[0] && (
          <div className="px-1.5 pb-1" role="listbox" aria-label="New arrivals">
            {row(heldArrivals[0])}
          </div>
        )}
        <FootLine variant="pane">
          <FootLineCounts>
            {doneItems.length} done{showDone ? "" : " · hidden"}
          </FootLineCounts>
          <FootLineActions>{doneToggle}</FootLineActions>
        </FootLine>
      </SidebarFooter>
    </Sidebar>
  )

  const idx = activeItem ? activeRows.indexOf(activeItem) : -1
  const next = activeRows[idx + 1]
  const previous = activeRows[idx - 1]
  const clock = (value: string) => {
    const time = new Date(value)
    return Number.isNaN(time.valueOf()) ? value : time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  }

  const context = (item: UnifiedRequestItem) => {
    const facts = [
      ["From", item.agent],
      ["For", item.ref?.title || item.card?.subject],
      ["Kind", kindLabel(item)],
      ["Asked", item.created && clock(item.created)],
      [
        "Status",
        (settled.has(item.id) ? "Settled" : item.outcomeText) ||
          (item.held ? "Held for later" : item.done ? item.status : "Waiting"),
      ],
    ].filter((fact): fact is [string, string] => Boolean(fact[1]))
    const trail = [
      [
        item.created,
        `${item.agent} asked for ${item.category === "approval" ? "approval" : item.category === "proposal" ? "a review" : "an answer"}`,
      ],
      [item.card?.responded, item.outcomeText || item.card?.status],
      [item.card?.delivered, "Answer delivered"],
    ].filter((fact): fact is [string, string] => Boolean(fact[0] && fact[1]))
    return (
      <section aria-label="About this request" className="flex min-w-0 flex-col gap-5">
        <div>
          <SectionLabel trailing={<div className="flex items-center gap-1">{menuFor(item)}</div>}>Request</SectionLabel>
          <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            {facts.map(([term, value]) => (
              <div key={term} className="contents">
                <Text as="dt" variant="label" tone="muted">
                  {term}
                </Text>
                <Text as="dd" variant="chrome" className="wrap-anywhere">
                  {value}
                </Text>
              </div>
            ))}
          </dl>
        </div>
        {trail.length > 0 && (
          <Timeline>
            <TimelineGroup label="Trail">
              {trail.map(([at, label], i) => (
                <TimelineItem key={`${at}:${label}`} time={clock(at)} active={i === trail.length - 1}>
                  {label}
                </TimelineItem>
              ))}
            </TimelineGroup>
          </Timeline>
        )}
      </section>
    )
  }

  const filtersActive = settledOnly || filterKind !== "all" || Object.values(gateFilter).some(Boolean)
  const actionDock = (
    <fieldset
      ref={setFooterTarget}
      aria-label={activeItem ? `Actions for ${activeItem.title}` : undefined}
      className="max-h-[50%] shrink-0 overflow-y-auto empty:hidden"
    />
  )
  const detail = activeItem ? (
    <section
      ref={detailRef}
      tabIndex={-1}
      aria-label="Selected request"
      data-requests-pane
      className={`@container/request min-w-0 py-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${narrow ? "px-3" : "h-full min-h-0 overflow-y-auto px-6"}`}
    >
      <div className="mb-2 flex min-w-0 items-center gap-2">
        <Text variant="label" tone="muted">
          {idx + 1} of {activeRows.length}
          {workThrough ? " waiting" : ""}
        </Text>
        <Button
          variant="ghost"
          size="xs"
          className="@2xl/request:hidden"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
        >
          Details <Icon name="chevron-down" size={12} />
        </Button>
        {narrow && !workThrough && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              queueRef.current?.focus()
              queueRef.current?.scrollIntoView({ block: "start" })
            }}
          >
            Requests
          </Button>
        )}
        <div className="ml-auto flex gap-1">
          {workThrough && activeRows.length > 1 && (
            <Button variant="ghost" size="xs" onClick={() => setSelectedId((next ?? activeRows[0] ?? activeItem).id)}>
              Skip for now <Kbd size="xs">s</Kbd>
            </Button>
          )}
          <IconButton
            label="Previous request"
            shortcut="K"
            icon={<Icon name="chevron-up" size={14} />}
            disabled={!previous}
            onClick={() => previous && setSelectedId(previous.id)}
          />
          <IconButton
            label="Next request"
            shortcut="J"
            icon={<Icon name="chevron-down" size={14} />}
            disabled={!next}
            onClick={() => next && setSelectedId(next.id)}
          />
        </div>
      </div>
      <div className="grid min-w-0 gap-6 @2xl/request:grid-cols-[minmax(0,1fr)_minmax(11rem,24%)]">
        <div className="min-w-0">
          {requestDecision(activeItem, footerTarget)}
          {next && (
            <Item as="button" size="xs" className="mt-2" onClick={() => setSelectedId(next.id)}>
              <Text tone="muted" variant="label">
                Next
              </Text>
              <ItemMedia>{categoryIcon(next.category)}</ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>{next.title}</ItemTitle>
                <Text tone="muted" variant="label">
                  {next.agent} {renderRiskBadge(next.risk)}
                </Text>
              </ItemContent>
              <ItemTrailing>
                <Icon name="chevron-down" size={14} />
              </ItemTrailing>
            </Item>
          )}
        </div>
        <div className={`${detailsOpen ? "block" : "hidden"} @2xl/request:block`}>{context(activeItem)}</div>
      </div>
    </section>
  ) : (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          {settledOnly
            ? "No settled requests match"
            : items.length && filterKind !== "all"
              ? "No matching requests"
              : "Nothing is waiting on you"}
        </EmptyTitle>
        <EmptyDescription>Questions, approvals and proposals from every agent land here.</EmptyDescription>
      </EmptyHeader>
      {doneItems.length > 0 && doneToggle}
    </Empty>
  )

  const workButton = (
    <Button
      size="sm"
      variant="outline"
      disabled={!filteredWaiting.length && !workThrough}
      onClick={() => {
        setSettledOnly(false)
        setWorkThrough((w) => !w)
      }}
    >
      {workThrough ? (viewMode === "agent" ? "Back to By agent" : "Back to Queue") : "Work through"}
    </Button>
  )

  return (
    <div ref={rootRef} tabIndex={-1} className="flex h-full min-h-0 flex-col bg-background outline-none">
      <ViewHeader
        compact
        controlsAlign="start"
        title="Requests"
        summary={
          <>
            {settledOnly
              ? `${visibleRows.length} settled`
              : waitingItems.length
                ? `${visibleWaitingItems.length} waiting`
                : loading
                  ? "Loading"
                  : error
                    ? "Unavailable"
                    : "All clear"}{" "}
            {heldArrivals.length > 0 && (
              <Button size="xs" variant="ghost" onClick={revealArrivals}>
                {heldArrivals.length} new
              </Button>
            )}
          </>
        }
        leading={
          !narrow && !workThrough && viewMode === "queue" ? (
            <SidebarToggle
              open={sidebar.open}
              onToggle={sidebar.toggle}
              label={sidebar.open ? "Hide queue" : "Show queue"}
              shortcut="⌘B"
            />
          ) : undefined
        }
        viewSwitch={
          !workThrough && (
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
          )
        }
        trailing={
          <>
            {!narrow && workButton}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="chrome-icon" size="icon-sm" aria-label="Requests menu">
                    <Icon name="ellipsis" size={16} />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setShowDone((v) => !v)}>
                  {showDone ? "Hide done" : "Show done"}
                </DropdownMenuItem>
                {bulkApprovable.length > 1 && (
                  <DropdownMenuItem onClick={() => void bulkApproveAllApprovals()}>
                    Approve all ({bulkApprovable.length})
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      >
        <Button
          size="icon-sm"
          variant="chrome-icon"
          aria-label={filtersActive ? "Filters active" : "Filters"}
          title="Filters"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <Icon name="list-filter" size={15} />
          {filtersActive && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
        </Button>
        {narrow && workButton}
      </ViewHeader>
      {filtersOpen && (
        <fieldset
          aria-label="Request filters"
          className="flex max-h-40 shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-b border-border px-3 py-1.5"
        >
          <Button
            size="sm"
            variant={settledOnly ? "secondary" : "ghost"}
            aria-pressed={settledOnly}
            onClick={() => {
              setWorkThrough(false)
              setSettledOnly(!settledOnly)
            }}
          >
            Settled
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="sm">
                  Kind: {kinds.find((k) => k.id === filterKind)?.label}
                  <Icon name="chevron-down" size={12} />
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuRadioGroup value={filterKind} onValueChange={(v) => setFilterKind(v as typeof filterKind)}>
                {kinds
                  .filter((k) => k.id !== "proposal" || hasProposals || items.some((i) => i.category === "proposal"))
                  .map((k) => (
                    <DropdownMenuRadioItem key={k.id} value={k.id}>
                      {k.label}
                      <Text variant="label" tone="muted" className="ml-auto">
                        {
                          (settledOnly ? items.filter((r) => settled.has(r.id)) : waitingItems).filter(
                            (r) => k.id === "all" || r.category === k.id,
                          ).length
                        }
                      </Text>
                    </DropdownMenuRadioItem>
                  ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {hasGate && (
            <fieldset className="mb-2 flex flex-col gap-1" aria-label="Gatecrasher approvals">
              {(["tier", "source", "kind"] as const)
                .filter((key) => gateOptions[key].length)
                .map((key) => (
                  <div key={key} className="flex flex-wrap items-center gap-1">
                    <Text variant="label">{key.charAt(0).toUpperCase() + key.slice(1)}</Text>
                    {["", ...gateOptions[key]].map((value) => (
                      <Button
                        key={value}
                        variant={gateFilter[key] === value ? "secondary" : "ghost"}
                        size="xs"
                        aria-pressed={gateFilter[key] === value}
                        onClick={() => setGateFilter((f) => ({ ...f, [key]: value }))}
                      >
                        {value || "Any"}
                      </Button>
                    ))}
                  </div>
                ))}
            </fieldset>
          )}
        </fieldset>
      )}
      {error && (
        <div className="flex items-center justify-between gap-2 px-3">
          <MessageNotice tone="error" role="alert">
            {error}
          </MessageNotice>
          <Button ref={retryRef} size="xs" variant="outline" onClick={() => void loadAll()}>
            Retry
          </Button>
        </div>
      )}
      <OverlayRegion className="flex min-h-0 flex-1 flex-col">
        {loading && !items.length ? (
          <div className="grid flex-1 place-items-center">
            <Spinner />
          </div>
        ) : workThrough ? (
          <>
            <div className="min-h-0 flex-1 overflow-auto">{detail}</div>
            {actionDock}
          </>
        ) : viewMode === "agent" ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {!visibleRows.length && detail}
              {[...new Set(visibleRows.map((r) => r.agent))].map((agent) => (
                <section key={agent} className="mx-auto mb-4 flex max-w-3xl flex-col gap-2">
                  <SectionLabel
                    trailing={
                      agentTarget && (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => void desk.open(agentTarget.view, agentTarget.options)}
                        >
                          {agentTarget.label}
                        </Button>
                      )
                    }
                  >
                    {agent} ·{" "}
                    {settledOnly
                      ? visibleRows.filter((r) => r.agent === agent).length
                      : visibleRows.filter((r) => r.agent === agent && !r.done).length}{" "}
                    {settledOnly ? "settled" : "waiting"}
                  </SectionLabel>
                  {visibleRows
                    .filter((r) => r.agent === agent)
                    .map((item) => (
                      <div
                        key={item.id}
                        onFocusCapture={() => setSelectedId(item.id)}
                        onClick={() => setSelectedId(item.id)}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <Text variant="label" tone="muted">
                            {[kindLabel(item), item.ageText, item.held && !item.done ? "held" : "", item.outcomeText]
                              .filter(Boolean)
                              .join(" · ")}
                          </Text>
                          <div className="flex gap-1">{menuFor(item)}</div>
                        </div>
                        {requestDecision(item)}
                      </div>
                    ))}
                </section>
              ))}
            </div>
            <ArrivalMarker count={heldArrivals.length} onReveal={revealArrivals} />
            <FootLine>
              <FootLineCounts>{doneItems.length} done</FootLineCounts>
              <FootLineActions>{doneToggle}</FootLineActions>
            </FootLine>
          </>
        ) : narrow ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {detail}
              <div className="border-t border-border">{queue}</div>
            </div>
            {actionDock}
          </>
        ) : (
          <SidebarLayout
            side="left"
            width="lg"
            minWidth={200}
            maxWidth={420}
            open={sidebar.open}
            onOpenChange={sidebar.setOpen}
            sizePx={sidebar.sizePx}
            onSizeChange={sidebar.setSizePx}
            narrowBelow={0}
            collapsedHandle={false}
            shortcut
            sidebar={queue}
          >
            <div className="min-h-0 flex-1 overflow-auto">{detail}</div>
            {actionDock}
          </SidebarLayout>
        )}
      </OverlayRegion>
    </div>
  )
}
