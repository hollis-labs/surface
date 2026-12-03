/**
 * The conversation stream as items. One stream carries every run of a conversation, the
 * user's own messages included, so the same reducer draws a first paint from history, a
 * live answer, another tab's turn, and a reconnect. It is pure: events in, state out.
 *
 * It builds on the run reducer (reduce.ts) and adds what a conversation needs: a run starts
 * when its run.start arrives, the user's message comes from the stream (and takes the place
 * of the one the sending page already drew, by request id), a finished part carries its
 * whole content in `final` (so a client that takes no deltas draws the same thing), and the
 * cursor, the holder of the input and the generation are kept.
 */
import {
  append,
  type BackgroundTask,
  type ChatItem,
  type ChatState,
  endRun,
  patch,
  reduceEvent,
  remove,
  startRun,
  type TextSegment,
} from "./reduce.ts"
import type { StreamEvent } from "./stream.ts"

const TERMINAL = new Set(["run.finish", "run.error", "run.abort"])
/** In `parts`: the item the user's message of this run is, while that message is open. */
const USER = "@user"
/**
 * In `parts`: a text part of a joined text item, as `join:<item id>`; its text is its segment
 * in `joins`.
 *
 * A host may end a text part and start the next wherever another update of the turn lands (a
 * tool's progress, usage), so one message can arrive as consecutive text parts cut mid-word or
 * mid-reference. Parts of the same run and message with nothing drawn between them are one
 * text: one item, so the message is read and drawn as one Markdown string. A tool call, a
 * card, a note or the person's message between them keeps them apart. Each part keeps its own
 * segment of the item, so its deltas, its final and a restart change only its own text.
 */
const JOIN = "join:"

/** The id of the item for a message the user sent with this request id. */
export const userItemId = (requestId: string) => `user:${requestId}`

const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** A finished part's text: `final` is `{text}` for text parts and `{text, is_error}` for a tool's result. */
function finalText(final: unknown): string | undefined {
  const text = record(final).text
  return typeof text === "string" ? text : undefined
}

const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined)

/** The tasks of an agent.background activity; anything malformed is left out. */
function backgroundTasks(value: Record<string, unknown>): BackgroundTask[] {
  const tasks = Array.isArray(value.tasks) ? value.tasks : []
  const out: BackgroundTask[] = []
  for (const t of tasks) {
    const r = record(t)
    const id = text(r.id) ?? text(r.label)
    if (!id) continue
    out.push({ id, label: text(r.label) ?? id, kind: text(r.kind) ?? "task", state: text(r.state) ?? "running" })
  }
  return out
}

/** The label of a message the app wrote and nobody typed, from the turn's meta. */
function autoLabel(meta: Record<string, unknown> | undefined): string | undefined {
  const own = record(meta)
  const auto = own.auto ?? record(own.meta).auto
  if (typeof auto === "string" && auto) return auto
  return auto === true ? "automatic" : undefined
}

/** The text item a new text part of this run and message carries on, if it is the last item. */
function joinable(s: ChatState, run: string, messageId: string | null | undefined): ChatItem | null {
  const last = s.ids[s.ids.length - 1]
  const it = last === undefined ? undefined : s.items[last]
  if (it?.kind !== "text" || it.streaming || it.runId !== run) return null
  // Only within one message the wire names: without ids, two messages are never one text.
  return messageId && it.messageId === messageId ? it : null
}

/** The item a joined part writes into. */
function joinOf(kind: string | undefined): string | null {
  return kind?.startsWith(JOIN) ? kind.slice(JOIN.length) : null
}

/** The state without the joins of a run no longer followed. */
function unjoined(s: ChatState): ChatState {
  if (!s.joins) return s
  const { joins: _done, ...rest } = s
  return rest
}

/** Sets a joined item's segments; its text and whether it streams follow from them. */
function withSegments(s: ChatState, id: string, segments: readonly TextSegment[]): ChatState {
  const text = segments.map((g) => g.text).join("")
  const streaming = segments.some((g) => g.open)
  return patch({ ...s, joins: { ...s.joins, [id]: segments } }, id, (it) =>
    it.kind === "text" && (it.text !== text || it.streaming !== streaming) ? { ...it, text, streaming } : it,
  )
}

/** Changes one part's segment of a joined item. */
function segment(s: ChatState, id: string, part: string, change: (g: TextSegment) => TextSegment): ChatState {
  const segments = s.joins?.[id]
  if (!segments) return s
  return withSegments(
    s,
    id,
    segments.map((g) => (g.part === part ? change(g) : g)),
  )
}

/** One event of the conversation, in order. An event at or before the cursor changes nothing. */
export function reduceConversation(state: ChatState, ev: StreamEvent): ChatState {
  if (typeof ev.seq === "number" && ev.seq > 0) {
    if (ev.seq <= (state.cursor ?? 0)) return state
    state = { ...state, cursor: ev.seq }
  }
  const s = state

  // Conversation-level events carry no run.
  if (ev.verb === "activity" && ev.kind?.startsWith("chat.")) {
    const value = record(ev.value)
    if (ev.kind === "chat.lease") {
      // {state: "acquired" | "released", attachment, previous?}; a renewal is not published.
      const holder = value.state === "released" ? null : value.attachment
      return { ...s, holder: typeof holder === "string" && holder ? holder : null }
    }
    if (ev.kind === "chat.generation" && typeof value.generation === "number") {
      return { ...s, generation: value.generation, holder: null }
    }
    if (ev.kind === "chat.steer") {
      // A message the owner sent into the running run ("send now"): drawn as the owner's
      // message at this point of the run. The page that sent it already shows it (by request id).
      const said = text(value.text) ?? ""
      const request = text(value.request_id)
      const id = request ? userItemId(request) : `${ev.run_id || "run"}:steer:${ev.seq}`
      const had = s.items[id]
      if (had?.kind === "user") {
        const nextText = said && !had.text ? said : had.text
        const nextTime = ev.time ?? had.time
        if (nextText !== had.text || nextTime !== had.time) {
          return patch(s, id, () => ({ ...had, text: nextText, ...(nextTime ? { time: nextTime } : {}) }))
        }
        return s
      }
      return append(s, { kind: "user", id, text: said, ...(ev.time ? { time: ev.time } : {}) })
    }
    if (ev.kind !== "chat.approval") return s
  }
  // What the agent runs in the background: the latest says it all.
  if (ev.verb === "activity" && ev.kind === "agent.background")
    return { ...s, background: backgroundTasks(record(ev.value)) }
  if (ev.verb === "gap") {
    // What was being drawn of the run in progress cannot be trusted: drop it and say so.
    // A joined text keeps its finished parts: only the open ones are dropped.
    let next = s
    for (const id of s.ids) {
      const it = s.items[id]
      const segments = s.joins?.[id]
      if (it?.kind === "text" && segments) {
        const kept = segments.filter((g) => !g.open)
        next = kept.length ? withSegments(next, id, kept) : remove(next, id)
      } else if ((it?.kind === "text" && it.streaming) || (it?.kind === "tool" && it.status === "running"))
        next = remove(next, id)
    }
    return append(
      { ...unjoined(next), messageId: null, parts: {} },
      {
        kind: "notice",
        // A gap carries no cursor of its own: it is named by the last event taken.
        id: `gap:${s.cursor ?? 0}`,
        text: "Part of this conversation could not be replayed.",
        tone: "quiet",
      },
    )
  }
  if (!ev.run_id) return s

  // A run begins with run.start; one joined part-way is picked up at its next event.
  let cur = s
  if (ev.verb === "run.start" || (cur.run !== ev.run_id && !TERMINAL.has(ev.verb))) {
    if (cur.run && cur.run !== ev.run_id) cur = endRun(cur)
    cur = { ...startRun(unjoined(cur), ev.run_id), error: "" }
    if (ev.verb === "run.start") {
      // A turn the agent took by itself: no owner message, and its header says so.
      const meta = record(ev.meta)
      if (meta.started_by === "agent" && !cur.agentRuns?.[ev.run_id]) {
        const auto = text(meta.auto)
        const cause = text(meta.cause)
        const start = { ...(auto ? { auto } : {}), ...(cause ? { cause } : {}) }
        cur = { ...cur, agentRuns: { ...cur.agentRuns, [ev.run_id]: start } }
      }
      return cur
    }
  }
  if (cur.run !== ev.run_id) return cur
  const run = ev.run_id
  const key = (part: string) => `${run}:${part}`

  switch (ev.verb) {
    case "message.start": {
      cur = reduceEvent(cur, ev)
      if (ev.role !== "user") {
        if (!(USER in cur.parts)) return cur
        const { [USER]: _open, ...parts } = cur.parts
        return { ...cur, parts }
      }
      const meta = record(ev.meta)
      const request = typeof meta.request_id === "string" ? meta.request_id : ""
      const id = request ? userItemId(request) : key(`user:${ev.message_id ?? ""}`)
      const auto = autoLabel(meta)
      const had = cur.items[id]
      // The page that sent it already shows it: the item stays, in its place, taking the wire timestamp when given.
      const item: ChatItem =
        had?.kind === "user"
          ? ev.time && had.time !== ev.time
            ? { ...had, time: ev.time }
            : had
          : {
              kind: "user",
              id,
              text: "",
              ...(auto ? { auto } : {}),
              ...(ev.time ? { time: ev.time } : {}),
            }
      return append({ ...cur, parts: { ...cur.parts, [USER]: id } }, item)
    }
    case "message.end": {
      cur = reduceEvent(cur, ev)
      if (!(USER in cur.parts)) return cur
      const { [USER]: _open, ...parts } = cur.parts
      return { ...cur, parts }
    }
    case "part.start": {
      const user = cur.parts[USER]
      if (user && ev.part_id && ev.kind === "text") {
        return { ...cur, parts: { ...cur.parts, [ev.part_id]: `user:${user}` } }
      }
      // A run that answers means an interrupted turn's offer was taken up (as reduceEvent does).
      const base = cur.interrupted ? { ...cur, interrupted: null } : cur
      const known = ev.part_id ? cur.parts[ev.part_id] : undefined
      const again = joinOf(known)
      if (ev.part_id && ev.kind === "text" && again) {
        // A part that starts again replaces its own text; the other parts keep theirs.
        return segment(base, again, ev.part_id, (g) => ({ ...g, text: "", open: true }))
      }
      const prior =
        ev.part_id && ev.kind === "text" && known === undefined
          ? joinable(cur, run, ev.message_id || cur.messageId)
          : null
      if (ev.part_id && prior?.kind === "text") {
        const first = prior.partId ?? prior.id
        const segments = base.joins?.[prior.id] ?? [{ part: first, text: prior.text, open: false }]
        const parts = { ...base.parts, [first]: `${JOIN}${prior.id}`, [ev.part_id]: `${JOIN}${prior.id}` }
        return withSegments({ ...base, parts }, prior.id, [...segments, { part: ev.part_id, text: "", open: true }])
      }
      const next = reduceEvent(cur, ev)
      // An agent-started run's header goes on its first text.
      const start = next.agentRuns?.[run]
      if (start && !start.first && ev.kind === "text" && ev.part_id && next.items[key(ev.part_id)])
        return { ...next, agentRuns: { ...next.agentRuns, [run]: { ...start, first: key(ev.part_id) } } }
      return next
    }
    case "part.delta": {
      const kind = ev.part_id ? cur.parts[ev.part_id] : undefined
      if (kind?.startsWith("user:") && ev.text) {
        const add = ev.text
        return patch(cur, kind.slice(5), (it) => (it.kind === "user" && !it.auto ? { ...it, text: it.text + add } : it))
      }
      const join = joinOf(kind)
      if (join && ev.part_id && ev.text) {
        const add = ev.text
        return segment(cur, join, ev.part_id, (g) => ({ ...g, text: g.text + add }))
      }
      return reduceEvent(cur, ev)
    }
    case "part.end": {
      const kind = ev.part_id ? cur.parts[ev.part_id] : undefined
      if (!ev.part_id || !kind) return cur
      const text = finalText(ev.final)
      if (kind.startsWith("user:")) {
        if (text === undefined) return cur
        return patch(cur, kind.slice(5), (it) =>
          it.kind === "user" && !it.auto && it.text !== text ? { ...it, text } : it,
        )
      }
      if (kind === "text") {
        return patch(cur, key(ev.part_id), (it) =>
          it.kind === "text" ? { ...it, text: text ?? it.text, streaming: false } : it,
        )
      }
      const join = joinOf(kind)
      if (join) {
        // The finished part's whole text replaces what streamed of it, in its own place.
        return segment(cur, join, ev.part_id, (g) => ({ ...g, text: text ?? g.text, open: false }))
      }
      if (kind.startsWith("result:")) {
        const failed = record(ev.final).is_error === true
        return patch(cur, kind.slice(7), (it) =>
          it.kind === "tool" ? { ...it, result: text ?? it.result ?? "", status: failed ? "error" : it.status } : it,
        )
      }
      return reduceEvent(cur, ev)
    }
    case "run.finish":
    case "run.error":
    case "run.abort":
      return unjoined(endRun(reduceEvent(cur, ev)))
    default:
      return reduceEvent(cur, ev)
  }
}
