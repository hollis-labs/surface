/**
 * A conversation on the conversation wire, kept outside any interface framework. It offers
 * what the run store (store.ts) offers, so whatever draws one draws the other, and adds
 * what a durable conversation brings: it survives a reload, another tab can watch or take
 * over, and a turn started anywhere shows here.
 *
 * History policy: start() attaches, reads the latest runs in one window (GET …/history) and
 * draws them at once, then follows the stream after the window's head; a reconnect resumes
 * after the last event seen. Older runs are read on demand (loadOlder, jumpTo). A host whose
 * wire has no history is read from the beginning of the stream instead, as before. Nothing is
 * fetched on a timer or on focus.
 *
 * It assumes nothing about which agent runs the turns: only the wire.
 */
import {
  type Attachment,
  type Conversation,
  type ConversationApi,
  type ConversationOptions,
  conversationApi,
  type HistoryWindow,
  isClosed,
  isStale,
  type Role,
  type SearchHit,
  type StreamMode,
} from "./conversation.ts"
import { reduceConversation, userItemId } from "./conversation-reduce.ts"
import { append, type ChatState, initialState, lastMessageText, remove, startRun } from "./reduce.ts"
import type { RunEnd } from "./stream.ts"
import { type Decision, HostError, type HostState, type StreamEvent } from "./stream.ts"

export interface ConversationStoreOptions extends ConversationOptions {
  /** The agent whose conversation this is. */
  agent: string
  /** "controller" may type; "viewer" only watches. Default controller. */
  role?: Role
  /** Default "deltas". */
  stream?: StreamMode
  /** Whether the host has an agent and a model. The wire does not say; a host that knows passes this. */
  hostState?: () => Promise<HostState>
  /** An api made elsewhere (tests). */
  api?: ConversationApi
  /** How listeners are told: default once per animation frame (a microtask without one). */
  schedule?: (flush: () => void) => void
  /** Runs per history window (each run is a message and its reply). 0: replay the stream from the start. Default 13. */
  historyRuns?: number
}

/** One assistant message completed while this page watched, before a delayed decision arrives. */
export interface CompletedMessage {
  conversationId: string
  runId: string
  messageId: string
  /** The wire timestamp when available, otherwise when this page observed completion. */
  endedAt: number
}

/**
 * Why a message was not sent, so the caller can say so in its own words:
 * - "running": a run is going in this page (or a send is on its way): wait for its end
 * - "empty": nothing to send
 * - "connecting": the page has not attached yet
 * - "watching": this window only watches
 * - "elsewhere": another window has the input (403)
 * - "busy": the host is still working on a run this page has not seen (409)
 * - "unreachable": the host did not answer (a network error, or a gateway's 502, 503 or 504)
 * - "unsupported": the host cannot take a message into the running run (409 steer_unsupported)
 * - "refused": the host refused it for another reason, given in `message`
 */
export type SendRefusal =
  | "running"
  | "empty"
  | "connecting"
  | "watching"
  | "elsewhere"
  | "busy"
  | "unreachable"
  | "unsupported"
  | "refused"

/** What became of a send. `run` is the run the host started for it, when it said. */
export type SendOutcome = { ok: true; run?: string } | { ok: false; reason: SendRefusal; message: string }

/** Refusals a caller that queues explains itself; the others keep their notice in the thread (a remedy is there). */
const EXPLAINED_BY_QUEUE: ReadonlySet<SendRefusal> = new Set(["busy", "unreachable", "unsupported", "refused"])

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`

const defaultSchedule = (flush: () => void) => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush)
  else queueMicrotask(flush)
}

const ENDS: Record<string, RunEnd> = { "run.finish": "finish", "run.error": "error", "run.abort": "abort" }

export function createConversationStore(opts: ConversationStoreOptions) {
  const api = opts.api ?? conversationApi(opts)
  const schedule = opts.schedule ?? defaultSchedule
  let role: Role = opts.role ?? "controller"
  const mode: StreamMode = opts.stream ?? "deltas"

  let state: ChatState = initialState
  let conversation = ""
  let attachment = ""
  /** The head when this store attached: history is everything up to it. */
  let historyHead = 0
  /** The seq the oldest window read starts at: older windows are read before it. */
  let historyFrom = 0
  const historyRuns = opts.historyRuns ?? 13
  let sending = false
  /** start() could not reach the host (or the host has no agent): nothing can be sent. */
  let unreachable = false
  /** Runs seen to end, so a late acceptance never marks an ended run as going. */
  const ended = new Set<string>()
  let started: Promise<void> | null = null
  let following: AbortController | null = null
  let disposed = false
  let pending = false
  const listeners = new Set<() => void>()
  const runEnd = new Set<(run: string, how: RunEnd) => void>()
  const messageEnd = new Set<(message: CompletedMessage) => void>()

  const flush = () => {
    pending = false
    for (const fn of [...listeners]) fn()
  }
  const set = (next: ChatState) => {
    if (next === state) return
    state = next
    if (!pending) {
      pending = true
      schedule(flush)
    }
  }

  /** reduceConversation, noting the first item each run draws. */
  const reduceNoting = (s: ChatState, ev: StreamEvent, firsts: Record<string, string>): ChatState => {
    const before = s.ids.length
    const next = reduceConversation(s, ev)
    if (ev.run_id && next.ids.length > before && !(ev.run_id in firsts) && !s.runItems?.[ev.run_id])
      firsts[ev.run_id] = next.ids[before] as string
    return next
  }

  const onEvent = (ev: StreamEvent) => {
    // Replayed events must not restart completion timers or trigger another fallback read.
    if (ev.seq > 0 && ev.seq <= (state.cursor ?? 0)) return
    const messageId = ev.message_id || state.messageId
    const firsts: Record<string, string> = {}
    let next = reduceNoting(state, ev, firsts)
    if (Object.keys(firsts).length) next = { ...next, runItems: { ...next.runItems, ...firsts } }
    if (!next.loaded && (next.cursor ?? 0) >= historyHead) next = { ...next, loaded: true }
    set(next)
    if (
      ev.verb === "message.end" &&
      ev.run_id &&
      messageId &&
      ev.seq > historyHead &&
      lastMessageText(next, ev.run_id, messageId)
    ) {
      const wireTime = ev.time ? Date.parse(ev.time) : Number.NaN
      const message = {
        conversationId: conversation,
        runId: ev.run_id,
        messageId,
        endedAt: Number.isFinite(wireTime) ? wireTime : Date.now(),
      }
      for (const fn of [...messageEnd]) fn(message)
    }
    const how = ENDS[ev.verb]
    if (how && ev.run_id) {
      ended.add(ev.run_id)
      // Only the latest matter: an acceptance answers within moments of its run.
      if (ended.size > 64) ended.delete(ended.values().next().value as string)
    }
    // Only a run that ended while this page watched is announced, not one replayed from history.
    if (how && ev.run_id && ev.seq > historyHead) for (const fn of [...runEnd]) fn(ev.run_id, how)
  }

  async function attach(): Promise<Attachment> {
    const a = await api.attach(conversation, role, mode)
    attachment = a.attachment_id
    return a
  }

  /** Follow the stream until this store is disposed, attaching again when it must. */
  async function follow() {
    following?.abort()
    const control = new AbortController()
    following = control
    while (!control.signal.aborted && !disposed) {
      try {
        await api.follow(conversation, attachment, state.cursor ?? 0, onEvent, control.signal)
        return
      } catch (err) {
        if (control.signal.aborted || disposed) return
        try {
          if (isStale(err)) {
            // The agent's side was replaced. The log and the cursor are as they were; what it can do may not be.
            await attach()
            void readCapabilities()
            continue
          }
          if (isClosed(err)) {
            await moveTo(String(err.data.conversation_id ?? ""))
            continue
          }
        } catch {
          // Could not attach again: reported below.
        }
        set({ ...state, loaded: true, error: "The connection to the agent was lost. Reload to pick it up." })
        return
      }
    }
  }

  /**
   * Read the latest window and draw it at once. False when the host's wire has no history (the
   * stream is then read from the start). The cursor becomes the window's head.
   */
  async function loadLatest(): Promise<boolean> {
    if (!historyRuns) return false
    let w: HistoryWindow
    try {
      w = await api.history(conversation, { runs: historyRuns })
    } catch (err) {
      if (err instanceof HostError && (err.status === 404 || err.status === 405)) return false
      throw err
    }
    const firsts: Record<string, string> = {}
    let s: ChatState = { ...state, ids: [], items: {}, run: null, parts: {}, approval: null, cursor: 0 }
    for (const ev of w.events ?? []) s = reduceNoting(s, ev, firsts)
    historyHead = w.head
    historyFrom = w.from
    set({
      ...s,
      cursor: Math.max(s.cursor ?? 0, w.head),
      loaded: true,
      older: { more: w.more, loading: false },
      runItems: firsts,
    })
    return true
  }

  /** Add an older window above what is drawn. */
  function prepend(w: HistoryWindow) {
    const firsts: Record<string, string> = {}
    let s: ChatState = { ...initialState }
    for (const ev of w.events ?? []) s = reduceNoting(s, ev, firsts)
    const ids = [...s.ids.filter((id) => !(id in state.items)), ...state.ids]
    if (w.from) historyFrom = w.from
    set({
      ...state,
      ids,
      items: { ...s.items, ...state.items },
      older: { more: w.more, loading: false },
      runItems: { ...firsts, ...state.runItems },
    })
  }

  /** Read the window before the oldest drawn one. */
  async function loadOlder(): Promise<void> {
    if (!state.older?.more || state.older.loading || !historyFrom) return
    set({ ...state, older: { more: true, loading: true } })
    try {
      prepend(await api.history(conversation, { runs: historyRuns || 13, before: historyFrom }))
    } catch (err) {
      set({
        ...state,
        older: { more: true, loading: false },
        error: err instanceof Error ? err.message : "Older messages could not be read.",
      })
    }
  }

  /** Search the whole conversation, newest first. */
  async function search(text: string): Promise<SearchHit[]> {
    if (!conversation || !text.trim()) return []
    return (await api.search(conversation, text.trim())).hits
  }

  /** Make sure a search hit's run is drawn (reading back to it), and return its first item's id. */
  async function jumpTo(hit: SearchHit): Promise<string | undefined> {
    if (!state.runItems?.[hit.run_id] && historyFrom && hit.run_seq < historyFrom) {
      set({ ...state, older: { more: true, loading: true } })
      prepend(await api.history(conversation, { runs: 1, before: historyFrom, through: hit.run_seq }))
    }
    return state.runItems?.[hit.run_id]
  }

  /**
   * Whether the host takes a message into the running run (capabilities.steer). From the
   * conversation as opened when it says, else from GET /conversations/{id}; anything else: no.
   */
  async function readCapabilities(conv?: Conversation) {
    let caps = conv?.capabilities
    if (!caps || !("steer" in caps)) {
      try {
        caps = (await api.get(conversation)).capabilities
      } catch {
        caps = undefined
      }
    }
    const steer = caps?.steer === true
    if (state.steer !== steer) set({ ...state, steer })
  }

  /** The conversation was replaced by a new one: start over on it. */
  async function moveTo(id: string) {
    if (!id) {
      const now = await api.open(opts.agent)
      id = now.conversation_id
    }
    conversation = id
    const a = await attach()
    historyHead = a.head
    historyFrom = 0
    set({ ...initialState, host: state.host, loaded: a.head === 0 })
    void readCapabilities()
    await loadLatest().catch(() => false)
  }

  /** Attach to the agent's conversation and follow it, once. Safe to call more than once. */
  function start(): Promise<void> {
    started ??= (async () => {
      try {
        if (opts.hostState) {
          const host = await opts.hostState()
          set({ ...state, host })
          if (!host.available) {
            unreachable = true
            set({ ...state, loaded: true })
            return
          }
        } else {
          set({ ...state, host: { available: true, ready: true, model: "" } })
        }
        const conv = await api.open(opts.agent)
        conversation = conv.conversation_id
        const a = await attach()
        historyHead = a.head
        set({ ...state, loaded: a.head === 0, holder: conv.lease?.attachment ?? null, generation: conv.generation })
        void readCapabilities(conv)
        await loadLatest()
        void follow()
      } catch (err) {
        unreachable = !attachment
        set({ ...state, loaded: true, error: err instanceof Error ? err.message : "The agent could not be reached." })
      }
    })()
    return started
  }

  /**
   * The host accepted a turn and named its run: the page is busy from now, not from the run's
   * first event, so a second message in that gap queues instead of being refused. The run's
   * own run.start, when it comes, changes nothing more; a run already seen to end is left alone.
   */
  function accepted(run: string | undefined) {
    if (!run || state.run || ended.has(run)) return
    set(startRun(state, run))
  }

  /**
   * Send a message, and say what became of it. With `auto`, it is one the application wrote
   * and the person did not type. With `queued`, the caller explains a refusal beside its queue,
   * so only a refusal whose remedy is in the thread (Take over) is also set as the error. A
   * message the host answered itself counts as sent.
   *
   * With `now`, a message sent while a run is going goes into that run without stopping it
   * (delivery "now"; only where the host has capabilities.steer). With no run going it is an
   * ordinary turn.
   */
  async function trySend(
    text: string,
    how: { auto?: string; queued?: boolean; now?: boolean; quick?: boolean } = {},
  ): Promise<SendOutcome> {
    if (!text.trim()) return { ok: false, reason: "empty", message: "" }
    if (sending || (state.run && !how.now)) return { ok: false, reason: "running", message: "" }
    if (state.run && how.now && !state.steer)
      return { ok: false, reason: "unsupported", message: "This agent cannot take a message while it works." }
    if (!attachment)
      return unreachable
        ? { ok: false, reason: "unreachable", message: state.error || "The agent could not be reached." }
        : { ok: false, reason: "connecting", message: "" }
    if (role !== "controller") {
      const message = "This window is only watching. Take over to type."
      set({ ...state, error: message })
      return { ok: false, reason: "watching", message }
    }
    sending = true
    const request = newId()
    const id = userItemId(request)
    const nowIso = new Date().toISOString()
    set(
      append(
        { ...state, error: "" },
        how.auto
          ? { kind: "user", id, text: "", auto: how.auto, time: nowIso }
          : { kind: "user", id, text: text.trim(), time: nowIso },
      ),
    )
    const turn = () =>
      api.submit(conversation, {
        attachment,
        text,
        request_id: request,
        ...(how.auto ? { meta: { auto: how.auto } } : how.quick ? { meta: { surface_quick: true } } : {}),
        ...(how.now ? { delivery: "now" as const } : {}),
      })
    try {
      let reply: Awaited<ReturnType<typeof turn>> | undefined
      try {
        reply = await turn()
      } catch (err) {
        if (!isStale(err)) throw err
        // Attach again and send the same request: its id makes the retry safe.
        await attach()
        reply = await turn()
      }
      const run = typeof reply?.run_id === "string" && reply.run_id ? reply.run_id : undefined
      accepted(run)
      return run ? { ok: true, run } : { ok: true }
    } catch (err) {
      // The host refused the turn and said why (a reflex stopped it): the message stays.
      if (err instanceof HostError && err.status === 422) {
        set(append(state, { kind: "notice", id: `${id}:refused`, text: err.message, tone: "quiet" }))
        return { ok: true }
      }
      const reason: SendRefusal = !(err instanceof HostError)
        ? "unreachable"
        : err.status === 403
          ? "elsewhere"
          : err.status === 409
            ? err.code === "steer_unsupported"
              ? "unsupported"
              : "busy"
            : err.status === 502 || err.status === 503 || err.status === 504
              ? "unreachable"
              : "refused"
      const message =
        reason === "elsewhere"
          ? "Another window has the input. Take over to type here."
          : err instanceof HostError
            ? err.message
            : "The message could not be sent."
      set({ ...remove(state, id), error: how.queued && EXPLAINED_BY_QUEUE.has(reason) ? "" : message })
      return { ok: false, reason, message }
    } finally {
      sending = false
    }
  }

  /**
   * Send a message. With `auto`, it is one the application wrote and the person did not
   * type. Resolves false when it was not sent: a run is going, this page may not type, or
   * the host refused it (trySend says which). A message the host answered itself counts as sent.
   */
  async function send(text: string, how: { auto?: string } = {}): Promise<boolean> {
    return (await trySend(text, how)).ok
  }

  /**
   * Takes the input lease for this page (or renews it) before an answer or a stop: the host
   * applies those only for the holder, and the lease taken by a send lapses after 90 s, so a
   * question asked later in a long run would otherwise be refused. False when another window
   * holds it.
   */
  async function hold(): Promise<boolean> {
    try {
      await api.lease(conversation, attachment)
      return true
    } catch (err) {
      if (err instanceof HostError && (err.status === 409 || err.status === 403)) {
        set({ ...state, error: "Another window has the input. Take over to answer here." })
        return false
      }
      throw err
    }
  }

  function stop() {
    if (!state.run) return
    const run = state.run
    void hold()
      .then(async (ok) => {
        if (ok) await api.cancel(conversation, run, attachment)
      })
      .catch(() => undefined)
  }

  /** Answer the question the agent is waiting on. "session" lasts this conversation. */
  async function answer(decision: Decision) {
    const q = state.approval
    if (!q) return
    const ok = await hold().catch(() => true) // a transport error: let the answer say it
    if (!ok) return
    set({ ...state, approval: null })
    await api
      .approve(
        conversation,
        q.id,
        attachment,
        decision === "deny"
          ? { decision: "deny", scope: "once" }
          : { decision: "allow", scope: decision === "session" ? "conversation" : decision },
      )
      .catch((err) => {
        if (err instanceof HostError) set({ ...state, approval: q, error: err.message })
      })
  }

  /** End this conversation and start a new one. Every attached page follows to it. */
  async function newThread() {
    if (state.run) return
    try {
      await api.reset(opts.agent, attachment)
      // This page's own stream ends with "conversation closed" and follow() moves on.
    } catch (err) {
      set({ ...state, error: err instanceof Error ? err.message : "A new conversation could not be started." })
    }
  }

  /** Take the right to type from whoever holds it. A window that was only watching becomes a controller first. */
  async function takeover(): Promise<boolean> {
    try {
      if (role === "viewer") {
        const was = attachment
        role = "controller"
        await attach()
        void api.detach(conversation, was).catch(() => undefined)
        // The stream goes on under the new attachment, from where this window already is.
        void follow()
      }
      await api.takeover(conversation, attachment)
      set({ ...state, holder: attachment, error: "" })
      return true
    } catch (err) {
      set({ ...state, error: err instanceof Error ? err.message : "The input could not be taken over." })
      return false
    }
  }

  /**
   * The page is going (a reload, a closed tab): let go of the attachment, and of the input with
   * it, so the next page can type at once. React does not unmount on a reload, so dispose alone
   * would leave the input held until its lease lapsed.
   */
  function onPageHide() {
    if (conversation && attachment) void api.detach(conversation, attachment, true).catch(() => undefined)
  }
  if (typeof window !== "undefined") window.addEventListener("pagehide", onPageHide)

  /** Stop following and let go of the attachment. A run in progress goes on without this page. */
  function dispose() {
    disposed = true
    if (typeof window !== "undefined") window.removeEventListener("pagehide", onPageHide)
    following?.abort()
    // Detaching releases the input, so the next page (a reload, another tab) can type at once.
    if (conversation && attachment) void api.detach(conversation, attachment, true).catch(() => undefined)
  }

  return {
    get: (): ChatState => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    start,
    send,
    trySend,
    stop,
    answer,
    newThread,
    takeover,
    dispose,
    /** This page's attachment, to compare with `holder`. Empty until attached. */
    attachment: () => attachment,
    /** The conversation this page follows. Empty until opened. */
    conversation: () => conversation,
    /** "viewer" while this window only watches; a takeover makes it a controller. */
    role: (): Role => role,
    loadOlder,
    search,
    jumpTo,
    /** The stream is the history: there is nothing to read again. Kept so a caller of the run store need not change. */
    reload: async () => {},
    turnElsewhere: (_run: string) => {},
    /** Live assistant message completions, never re-announced by history or reconnect. */
    onMessageEnd: (fn: (message: CompletedMessage) => void) => {
      messageEnd.add(fn)
      return () => {
        messageEnd.delete(fn)
      }
    },
    /** Told when a run ended while this page watched. Returns the way to stop being told. */
    onRunEnd: (fn: (run: string, how: RunEnd) => void) => {
      runEnd.add(fn)
      return () => {
        runEnd.delete(fn)
      }
    },
  }
}

export type ConversationStore = ReturnType<typeof createConversationStore>
