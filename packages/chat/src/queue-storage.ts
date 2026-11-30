/**
 * Messages typed while an agent works, kept in the browser until they are sent, so leaving
 * the chat or reloading the page never loses them. Per session, in any `Storage`
 * (`localStorage` in a page); the server sees a message only when it is sent.
 */

/** Where a session's queued messages are kept, so a reload does not lose them. */
export interface QueueStorage {
  load(): string[]
  save(texts: string[]): void
}

/** A session whose queue is kept in this browser: enough to reopen its conversation. */
export interface QueuedSession {
  base: string
  session: string
  historyRuns: number
}

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">
const QUEUE_PREFIX = "chat.queue."
const browserStorage = (): KeyValue | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
const queueKey = (at: QueuedSession) => `${QUEUE_PREFIX}${at.base}:${at.session}`

/** A session's queue in local storage (this browser). Storage off or full: it lives as long as the page. */
export function localQueueStorage(at: QueuedSession, ls: KeyValue | undefined = browserStorage()): QueueStorage {
  return {
    load: () => {
      try {
        const saved = JSON.parse(ls?.getItem(queueKey(at)) ?? "null") as { items?: unknown } | null
        return Array.isArray(saved?.items) ? saved.items.filter((t): t is string => typeof t === "string") : []
      } catch {
        return []
      }
    },
    save: (texts) => {
      try {
        if (texts.length) ls?.setItem(queueKey(at), JSON.stringify({ ...at, items: texts }))
        else ls?.removeItem(queueKey(at))
      } catch {
        // storage off or full
      }
    },
  }
}

/** The sessions with queued messages kept in this browser, to send after a reload. */
export function queuedSessions(ls: KeyValue | undefined = browserStorage()): QueuedSession[] {
  const out: QueuedSession[] = []
  try {
    for (let i = 0; ls && i < ls.length; i++) {
      const key = ls.key(i)
      if (!key?.startsWith(QUEUE_PREFIX)) continue
      const saved = JSON.parse(ls.getItem(key) ?? "null") as Partial<QueuedSession> & { items?: unknown[] }
      if (typeof saved?.base === "string" && typeof saved.session === "string" && saved.items?.length)
        out.push({ base: saved.base, session: saved.session, historyRuns: Number(saved.historyRuns) || 13 })
    }
  } catch {
    // storage off, or an entry that is not ours
  }
  return out
}
