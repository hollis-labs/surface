import type { CompletedMessage } from "./conversation-store.ts"
import type { Decision, DecisionSummary, Event, Feedback, Gap } from "./pipeline.gen.ts"
import { type PipelineApi, type PipelineScope, pipelineApi } from "./pipeline.ts"

export interface DecisionState {
  loaded: boolean
  transport: "connecting" | "streaming" | "fallback" | "closed"
  cursor: number
  decisions: Record<string, DecisionSummary>
  /** Keys use messageKey(runId, messageId); recovered decisions use a null run. */
  decisionsByMessage: Record<string, string[]>
  feedback: Record<string, Feedback>
  gaps: Record<string, Gap>
  hasMore: boolean
  nextBefore: number
  error: string
}

export const messageKey = (runId: string | null, messageId: string) => JSON.stringify([runId, messageId])

export interface DecisionStoreOptions {
  scope: PipelineScope
  api?: PipelineApi
  /** Consecutive disconnects before event-driven GET fallback. Default 3. */
  attempts?: number
  /** Retry delay, injectable for tests. Never used to poll decisions. */
  retryDelay?: (attempt: number, signal: AbortSignal) => Promise<void>
}

function delay(attempt: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, Math.min(4000, 250 * 2 ** attempt))
    signal.addEventListener("abort", done, { once: true })
    if (signal.aborted) done()
  })
}

/** Separate from chat state: a late decision cannot reopen a message or restart its clock. */
export function createDecisionStore(opts: DecisionStoreOptions) {
  const api = opts.api ?? pipelineApi()
  const scope = { ...opts.scope }
  const control = new AbortController()
  const listeners = new Set<() => void>()
  const summaryHeads = new Map<string, number>()
  const ended = new Map<string, CompletedMessage>()
  let instance = ""
  let started: Promise<void> | undefined
  let fallbackRead: Promise<void> = Promise.resolve()
  let olderRead: Promise<void> | undefined
  let generation = 0
  let state: DecisionState = {
    loaded: false,
    transport: "connecting",
    cursor: 0,
    decisions: {},
    decisionsByMessage: {},
    feedback: {},
    gaps: {},
    hasMore: false,
    nextBefore: 0,
    error: "",
  }
  const active = () => !control.signal.aborted
  const set = (next: DecisionState) => {
    if (!active()) return
    state = next
    for (const fn of [...listeners]) fn()
  }
  const matches = (d: Decision) =>
    d.seat === scope.seat && d.session === scope.session && d.conversation_id === scope.conversation

  function put(decision: Decision, summary?: DecisionSummary, head?: number) {
    if (!matches(decision)) return
    const previous = state.decisions[decision.id]
    // A slower GET may finish after newer feedback arrived over SSE.
    if (summary && (head ?? 0) < (summaryHeads.get(decision.id) ?? 0)) summary = undefined
    const next = summary ?? {
      ...decision,
      feedback_count: previous?.feedback_count ?? 0,
      ...(previous?.last_verdict ? { last_verdict: previous.last_verdict } : {}),
    }
    if (head !== undefined && summary) summaryHeads.set(decision.id, head)
    let byMessage = state.decisionsByMessage
    if (
      decision.subject.kind === "message" &&
      decision.message_id &&
      (decision.run_id || decision.correlation === "recovered")
    ) {
      const key = messageKey(decision.run_id, decision.message_id)
      const ids = byMessage[key] ?? []
      if (!ids.includes(decision.id)) byMessage = { ...byMessage, [key]: [...ids, decision.id] }
    }
    set({ ...state, decisions: { ...state.decisions, [decision.id]: next }, decisionsByMessage: byMessage })
  }

  async function latest() {
    const current = ++generation
    const page = await api.list({ ...scope, limit: 500 }, control.signal)
    if (!active() || current !== generation) return
    summaryHeads.clear()
    set({ ...state, decisions: {}, decisionsByMessage: {}, feedback: {}, gaps: {}, cursor: page.head })
    for (const d of page.decisions ?? []) put(d, d, page.head)
    set({ ...state, loaded: true, hasMore: page.has_more, nextBefore: page.next_before, error: "" })
  }

  const resync = new Error("Pipeline retention or instance changed.")
  function onEvent(event: Event) {
    if (!active()) return
    if (event.type === "hello" && event.hello) {
      const changed = instance !== "" && instance !== event.hello.instance
      instance = event.hello.instance
      if (changed || event.hello.head < state.cursor) throw resync
      // hello describes the head ahead of replay; it must never advance the resume cursor.
      set({ ...state, transport: "streaming", error: "" })
      return
    }
    if (event.type === "gap" && event.reason === "retention") throw resync
    if (event.seq <= state.cursor) return
    if (event.type === "decision.created" && event.decision) put(event.decision)
    if (event.type === "feedback.recorded" && event.feedback) {
      const f = event.feedback
      const d = state.decisions[f.decision_id]
      if (d && !state.feedback[f.id]) {
        if (event.seq > (summaryHeads.get(d.id) ?? 0)) {
          summaryHeads.set(d.id, event.seq)
          put(d, { ...d, feedback_count: d.feedback_count + 1, last_verdict: f.verdict }, event.seq)
        }
        set({ ...state, feedback: { ...state.feedback, [f.id]: f } })
      }
    }
    if (event.type === "gap" && event.gap?.seat === scope.seat && event.gap.session === scope.session)
      set({ ...state, gaps: { ...state.gaps, [event.gap.id]: event.gap } })
    set({ ...state, cursor: event.seq })
  }

  /** Serialized reads avoid a slow earlier focus response replacing a newer summary. */
  function refresh(messages?: string[]): Promise<void> {
    fallbackRead = fallbackRead
      .then(async () => {
        if (!active()) return
        const current = generation
        const page = await api.list(
          { ...scope, ...(messages?.length ? { message: messages } : {}), limit: 500 },
          control.signal,
        )
        if (!active() || current !== generation) return
        for (const d of page.decisions ?? []) put(d, d, page.head)
        set({ ...state, loaded: true, error: "" })
      })
      .catch((err: unknown) => {
        set({ ...state, loaded: true, error: err instanceof Error ? err.message : "Decisions could not be read." })
      })
    return fallbackRead
  }

  async function follow() {
    let failures = 0
    while (active()) {
      try {
        await api.follow(
          state.cursor,
          (event) => {
            const before = state.cursor
            onEvent(event)
            if (state.cursor > before) failures = 0
          },
          control.signal,
        )
        if (!active()) return
        throw new Error("The pipeline event stream closed.")
      } catch (err) {
        if (!active()) return
        if (err === resync) {
          try {
            await latest()
            failures = 0
            continue
          } catch {
            /* use bounded reconnect below */
          }
        }
        if (++failures >= (opts.attempts ?? 3)) {
          set({
            ...state,
            loaded: true,
            transport: "fallback",
            error: "Live decisions unavailable; refreshing on message completion and focus.",
          })
          // Covers messages that ended while the failed connection was being established.
          if (ended.size) await refresh([...ended.values()].slice(-100).map((m) => m.messageId))
          return
        }
        await (opts.retryDelay ?? delay)(failures, control.signal)
      }
    }
  }

  function start(): Promise<void> {
    if (!active()) return Promise.resolve()
    started ??= (async () => {
      try {
        await latest()
        if (active()) void follow()
      } catch (err) {
        set({
          ...state,
          loaded: true,
          transport: "fallback",
          error: err instanceof Error ? err.message : "Decisions could not be read.",
        })
        if (active() && ended.size) await refresh([...ended.values()].slice(-100).map((m) => m.messageId))
      }
    })()
    return started
  }

  function loadOlder(): Promise<void> {
    if (olderRead) return olderRead
    if (!state.hasMore || !active()) return Promise.resolve()
    olderRead = (async () => {
      try {
        const current = generation
        const page = await api.list({ ...scope, before: state.nextBefore, limit: 500 }, control.signal)
        if (!active() || current !== generation) return
        for (const d of page.decisions ?? []) put(d, d, page.head)
        set({ ...state, hasMore: page.has_more, nextBefore: page.next_before })
      } catch (err) {
        set({ ...state, error: err instanceof Error ? err.message : "Older decisions could not be read." })
      } finally {
        olderRead = undefined
      }
    })()
    return olderRead
  }

  return {
    get: (): DecisionState => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    start,
    loadOlder,
    forMessage: (run: string, message: string): DecisionSummary[] =>
      [
        ...(state.decisionsByMessage[messageKey(run, message)] ?? []),
        ...(state.decisionsByMessage[messageKey(null, message)] ?? []),
      ].map((id) => state.decisions[id] as DecisionSummary),
    messageEnded: (message: CompletedMessage): Promise<void> => {
      if (message.conversationId !== scope.conversation) return Promise.resolve()
      const key = messageKey(message.runId, message.messageId)
      if (ended.has(key)) return Promise.resolve()
      ended.set(key, message)
      return state.transport === "fallback" ? refresh([message.messageId]) : Promise.resolve()
    },
    /** Pass visible history message IDs too, so a long conversation need not refetch unrelated rows. */
    focus: async (visibleMessages?: string[]): Promise<void> => {
      if (state.transport !== "fallback") return
      const ids = [...new Set(visibleMessages ?? [...ended.values()].map((m) => m.messageId))]
      if (!ids.length) await refresh()
      else for (let start = 0; start < ids.length; start += 100) await refresh(ids.slice(start, start + 100))
    },
    dispose: () => {
      control.abort()
      state = { ...state, transport: "closed" }
      listeners.clear()
    },
  }
}

export type DecisionStore = ReturnType<typeof createDecisionStore>
