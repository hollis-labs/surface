/**
 * Messages typed while an agent works, kept in the browser until they are sent, so leaving
 * the chat or reloading the page never loses them. Per session, in any `Storage`
 * (`localStorage` in a page); the server sees a message only when it is sent.
 *
 * Every tab of the app reads the same storage, so each message has an id that lasts across
 * tabs, a tab hears when another tab changes the queue, and sending takes a per-session lock
 * (Web Locks, where the page has them): the tab that waited re-reads the queue and does not
 * send what another tab already sent.
 */

/** A queued message. The id lasts across tabs and reloads. */
export interface QueuedMessage {
  quick?: boolean
  id: string
  text: string
}

/** Where a session's queued messages are kept, so a reload or another tab sees them. */
export interface QueueStorage {
  /** The kept queue; undefined when storage cannot be read. */
  load(): QueuedMessage[] | undefined
  /** Keep the queue; false when it could not be kept (storage off or full). */
  save(items: QueuedMessage[]): boolean
  /** Told when another tab changed this queue. Returns the way to stop being told. */
  watch?(fn: () => void): () => void
  /** Run `fn` while no other tab sends from this queue. */
  exclusive?<T>(fn: () => Promise<T>): Promise<T>
  /**
   * Every tab hears the same run end, and one message goes for each. Whether a tab's send
   * already went for this run end. Call it inside `exclusive`.
   */
  claimed?(run: string): boolean
  /** Record that a message went for this run end (after the host accepted it). */
  claim?(run: string): void
}

/** A session whose queue is kept in this browser: enough to reopen its conversation. */
export interface QueuedSession {
  base: string
  session: string
  historyRuns: number
}

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">
/** The part of the Web Locks API a queue needs. */
export interface QueueLocks {
  request<T>(name: string, fn: () => Promise<T>): Promise<T>
}
const QUEUE_PREFIX = "chat.queue."
const RUN_SUFFIX = "#run"
/** Run ends remembered per session: more than tabs can race over. */
const RUNS_KEPT = 20
const browserStorage = (): KeyValue | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
const browserLocks = (): QueueLocks | undefined => (globalThis.navigator as { locks?: QueueLocks } | undefined)?.locks
const queueKey = (at: QueuedSession) => `${QUEUE_PREFIX}${at.base}:${at.session}`

const isMessage = (v: unknown): v is QueuedMessage =>
  !!v && typeof (v as QueuedMessage).id === "string" && typeof (v as QueuedMessage).text === "string"

/**
 * A session's queue in local storage (this browser), locked per session with Web Locks where
 * the page has them (a secure context). Storage off or full: the queue lives as long as the
 * page. Without locks, the host refusing a second turn while one runs keeps a message from
 * going twice.
 */
export function localQueueStorage(
  at: QueuedSession,
  ls: KeyValue | undefined = browserStorage(),
  locks: QueueLocks | undefined = browserLocks(),
): QueueStorage {
  const key = queueKey(at)
  const readRuns = (): string[] => {
    try {
      const runs = JSON.parse(ls?.getItem(key + RUN_SUFFIX) ?? "[]") as unknown
      return Array.isArray(runs) ? runs.filter((r): r is string => typeof r === "string") : []
    } catch {
      return []
    }
  }
  return {
    load: () => {
      if (!ls) return undefined
      try {
        const saved = JSON.parse(ls.getItem(key) ?? "null") as { items?: unknown } | null
        return Array.isArray(saved?.items) ? saved.items.filter(isMessage) : []
      } catch {
        return undefined
      }
    },
    save: (items) => {
      if (!ls) return false
      try {
        if (items.length) ls.setItem(key, JSON.stringify({ ...at, items }))
        else {
          ls.removeItem(key)
          ls.removeItem(key + RUN_SUFFIX)
        }
        return true
      } catch {
        return false
      }
    },
    watch: (fn) => {
      if (typeof window === "undefined") return () => {}
      const onStorage = (e: StorageEvent) => {
        if (e.key === key || e.key === null) fn()
      }
      window.addEventListener("storage", onStorage)
      return () => window.removeEventListener("storage", onStorage)
    },
    exclusive: (fn) => (locks ? locks.request(key, fn) : fn()),
    claimed: (run) => readRuns().includes(run),
    claim: (run) => {
      try {
        ls?.setItem(key + RUN_SUFFIX, JSON.stringify([...readRuns().filter((r) => r !== run), run].slice(-RUNS_KEPT)))
      } catch {
        // storage off: each tab decides alone, and the host refuses a second turn
      }
    },
  }
}

/** The sessions with queued messages kept in this browser, to send after a reload. */
export function queuedSessions(ls: KeyValue | undefined = browserStorage()): QueuedSession[] {
  const out: QueuedSession[] = []
  let count = 0
  try {
    count = ls?.length ?? 0
  } catch {
    return out
  }
  for (let i = 0; ls && i < count; i++) {
    try {
      const key = ls.key(i)
      if (!key?.startsWith(QUEUE_PREFIX) || key.endsWith(RUN_SUFFIX)) continue
      const saved = JSON.parse(ls.getItem(key) ?? "null") as Partial<QueuedSession> & { items?: unknown[] }
      if (typeof saved?.base === "string" && typeof saved.session === "string" && saved.items?.length)
        out.push({ base: saved.base, session: saved.session, historyRuns: Number(saved.historyRuns) || 13 })
    } catch {
      // an entry that is not ours, or unreadable: the others still count
    }
  }
  return out
}
