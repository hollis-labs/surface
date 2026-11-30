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
import { append, type ChatItem, type ChatState, endRun, patch, reduceEvent, remove, startRun } from "./reduce.ts"
import type { StreamEvent } from "./stream.ts"

const TERMINAL = new Set(["run.finish", "run.error", "run.abort"])
/** In `parts`: the item the user's message of this run is, while that message is open. */
const USER = "@user"
/**
 * In `parts`: a text part that carries on the text item drawn just before it, as
 * `join:<offset>:<item id>`, where the offset is where the part's own text begins in that item.
 *
 * A host may end a text part and start the next wherever another update of the turn lands (a
 * tool's progress, usage), so one message can arrive as consecutive text parts cut mid-word or
 * mid-reference. Parts of the same run and message with nothing drawn between them are one
 * text: one item, so the message is read and drawn as one Markdown string. A tool call, a
 * card, a note or the person's message between them keeps them apart.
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

/** Parts without the joins into this item from `offset` on (a restarted part and those after it). */
function withoutJoins(parts: Readonly<Record<string, string>>, id: string, offset: number) {
  return Object.fromEntries(
    Object.entries(parts).filter(([, kind]) => {
      const join = joinOf(kind)
      return !join || join.id !== id || join.offset < offset
    }),
  )
}

/** A joined part's place: the item it writes into and where its own text begins there. */
function joinOf(kind: string | undefined): { id: string; offset: number } | null {
  if (!kind?.startsWith(JOIN)) return null
  const rest = kind.slice(JOIN.length)
  const colon = rest.indexOf(":")
  return { id: rest.slice(colon + 1), offset: Number(rest.slice(0, colon)) }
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
    if (ev.kind !== "chat.approval") return s
  }
  if (ev.verb === "gap") {
    // What was being drawn of the run in progress cannot be trusted: drop it and say so.
    // A text that carries on earlier parts keeps those parts: only the open one, the last
    // joined, is dropped.
    const kept = new Map<string, number>()
    for (const kind of Object.values(s.parts)) {
      const join = joinOf(kind)
      if (join) kept.set(join.id, Math.max(join.offset, kept.get(join.id) ?? 0))
    }
    let next = s
    for (const id of s.ids) {
      const it = s.items[id]
      const offset = kept.get(id)
      if (it?.kind === "text" && it.streaming && offset !== undefined)
        next = patch(next, id, () => ({ ...it, text: it.text.slice(0, offset), streaming: false }))
      else if ((it?.kind === "text" && it.streaming) || (it?.kind === "tool" && it.status === "running"))
        next = remove(next, id)
    }
    return append(
      { ...next, messageId: null, parts: {} },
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
    cur = { ...startRun(cur, ev.run_id), error: "" }
    if (ev.verb === "run.start") return cur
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
      // The page that sent it already shows it: the item stays, in its place.
      const item: ChatItem =
        had?.kind === "user" ? had : auto ? { kind: "user", id, text: "", auto } : { kind: "user", id, text: "" }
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
        // A joined part that starts again replaces its own text (and anything after it).
        const parts = { ...withoutJoins(base.parts, again.id, again.offset), [ev.part_id]: known as string }
        return patch({ ...base, parts }, again.id, (it) =>
          it.kind === "text" ? { ...it, text: it.text.slice(0, again.offset), streaming: true } : it,
        )
      }
      if (ev.part_id && ev.kind === "text" && known === "text") {
        // A part that starts again is drawn afresh, as before, without the parts joined to it.
        return reduceEvent({ ...cur, parts: withoutJoins(cur.parts, `${run}:${ev.part_id}`, 0) }, ev)
      }
      const prior = ev.part_id && ev.kind === "text" ? joinable(cur, run, ev.message_id || cur.messageId) : null
      if (ev.part_id && prior?.kind === "text") {
        const parts = { ...base.parts, [ev.part_id]: `${JOIN}${prior.text.length}:${prior.id}` }
        return patch({ ...base, parts }, prior.id, (it) => (it.kind === "text" ? { ...it, streaming: true } : it))
      }
      return reduceEvent(cur, ev)
    }
    case "part.delta": {
      const kind = ev.part_id ? cur.parts[ev.part_id] : undefined
      if (kind?.startsWith("user:") && ev.text) {
        const add = ev.text
        return patch(cur, kind.slice(5), (it) => (it.kind === "user" && !it.auto ? { ...it, text: it.text + add } : it))
      }
      const join = joinOf(kind)
      if (join && ev.text) {
        const add = ev.text
        return patch(cur, join.id, (it) => (it.kind === "text" ? { ...it, text: it.text + add } : it))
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
        // The finished part's whole text replaces what streamed of it, after the earlier parts.
        return patch(cur, join.id, (it) =>
          it.kind === "text"
            ? { ...it, text: it.text.slice(0, join.offset) + (text ?? it.text.slice(join.offset)), streaming: false }
            : it,
        )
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
      return endRun(reduceEvent(cur, ev))
    default:
      return reduceEvent(cur, ev)
  }
}
