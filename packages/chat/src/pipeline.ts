/** The output pipeline has its own wire and clock; it never appends to a closed chat message. */
import type { ConversationOptions } from "./conversation.ts"
import type { DecisionDetail, Decisions, Event, Feedback, FeedbackRequest } from "./pipeline.gen.ts"
import { HostError } from "./stream.ts"

export interface PipelineScope {
  seat: string
  session: string
  conversation: string
}

export interface DecisionQuery extends Partial<PipelineScope> {
  run?: string[]
  message?: string[]
  limit?: number
  before?: number
  after?: number
}

function query(values: DecisionQuery): string {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) for (const entry of value) q.append(key, entry)
    else if (value !== undefined) q.set(key, String(value))
  }
  return q.toString()
}

async function refusal(res: Response): Promise<HostError> {
  const data = await res.json().catch(() => ({}))
  return new HostError(res.status, data.message ?? `The pipeline answered ${res.status}.`, data.code ?? "", data)
}

/** Default goes through Surface's credential-holding allowlist proxy. */
export function pipelineApi(opts: ConversationOptions = {}) {
  const base = (opts.base ?? "/api/m/chat/h").replace(/\/$/, "")
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, { credentials: "same-origin", ...init }))

  async function request<T>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
    const res = await doFetch(`${base}${path}`, {
      signal,
      method: body === undefined ? "GET" : "POST",
      headers: { ...opts.headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (!res.ok) throw await refusal(res)
    return res.json() as Promise<T>
  }

  return {
    list: (filters: DecisionQuery, signal?: AbortSignal) => request<Decisions>(`/decisions?${query(filters)}`, signal),
    detail: (id: string, signal?: AbortSignal) =>
      request<DecisionDetail>(`/decisions/${encodeURIComponent(id)}`, signal),
    /** Reuse client_request_id when retrying; the server stamps actor and time. */
    feedback: (id: string, feedback: FeedbackRequest, signal?: AbortSignal) =>
      request<Feedback>(`/decisions/${encodeURIComponent(id)}/feedback`, signal, feedback),

    /** One connection. The store owns reconnect cursors, retention recovery and fallback. */
    async follow(after: number, onEvent: (event: Event) => void, signal: AbortSignal): Promise<void> {
      const res = await doFetch(`${base}/decisions/events?after=${after}`, {
        headers: { ...opts.headers, Accept: "text/event-stream" },
        signal,
      })
      if (!res.ok) throw await refusal(res)
      if (!res.body || !res.headers.get("content-type")?.includes("text/event-stream"))
        throw new Error("The pipeline did not return an event stream.")
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      const cancel = () => {
        void reader.cancel().catch(() => undefined)
      }
      signal.addEventListener("abort", cancel, { once: true })
      let buffer = ""
      try {
        while (!signal.aborted) {
          const { value, done } = await reader.read()
          if (done) return
          buffer += value
          let boundary = /\r?\n\r?\n/.exec(buffer)
          while (boundary) {
            const frame = buffer.slice(0, boundary.index)
            if (frame.length > 1_048_576) throw new Error("Pipeline event exceeds 1 MiB.")
            buffer = buffer.slice(boundary.index + boundary[0].length)
            const data = frame
              .split(/\r?\n/)
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5).replace(/^ /, ""))
              .join("\n")
            if (data) {
              const event = JSON.parse(data) as Event
              if (event.schema !== "pipeline.event/1" || !Number.isSafeInteger(event.seq) || event.seq < 0)
                throw new Error("Unsupported pipeline event.")
              onEvent(event)
            }
            boundary = /\r?\n\r?\n/.exec(buffer)
          }
          if (buffer.length > 1_048_576) throw new Error("Pipeline event exceeds 1 MiB.")
        }
      } finally {
        signal.removeEventListener("abort", cancel)
        await reader.cancel().catch(() => undefined)
        reader.releaseLock()
      }
    },
  }
}

export type PipelineApi = ReturnType<typeof pipelineApi>
