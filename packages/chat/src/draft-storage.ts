/**
 * The unsent text of a session's composer, one value per session that every composer of that
 * session shares while it is typed: two chat windows on one session show the same draft, and
 * a message sent from one leaves both empty. It is kept in the browser (`localStorage` in a
 * page), so it survives switching chats and reloads, and another tab of the app follows it
 * through the storage event.
 */

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">
/** Where another tab's change is heard: `window` in a page. */
type StorageEvents = Pick<Window, "addEventListener" | "removeEventListener">

/** One session's draft, shared by every composer of that session in the page. */
export interface SharedDraft {
  get(): string
  /** Change the draft for every composer of the session, and keep it. */
  set(text: string): void
  /** Told when the draft changes here or in another tab. Returns the way to stop being told. */
  subscribe(fn: () => void): () => void
}

const DRAFT_PREFIX = "chat.draft."
const browserStorage = (): KeyValue | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
const browserEvents = (): StorageEvents | undefined => (typeof window === "undefined" ? undefined : window)

/** A session's draft, kept in `ls` and heard from other tabs through `events`. Not shared: see sessionDraft. */
export function createSharedDraft(
  session: string,
  ls: KeyValue | undefined = browserStorage(),
  events: StorageEvents | undefined = browserEvents(),
): SharedDraft {
  const key = DRAFT_PREFIX + session
  const read = () => {
    try {
      return ls?.getItem(key) ?? ""
    } catch {
      return ""
    }
  }
  let value = read()
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const fn of [...listeners]) fn()
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== key && e.key !== null) return
    const next = e.key === null ? read() : (e.newValue ?? "")
    if (next === value) return
    value = next
    notify()
  }
  return {
    get: () => value,
    set: (text) => {
      if (text === value) return
      value = text
      try {
        if (text) ls?.setItem(key, text)
        else ls?.removeItem(key)
      } catch {
        // storage off or full: the draft lives as long as the page
      }
      notify()
    },
    subscribe: (fn) => {
      if (!listeners.size) {
        // Nobody listened for a while: another tab may have changed it meanwhile.
        value = read()
        events?.addEventListener("storage", onStorage)
      }
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
        if (!listeners.size) events?.removeEventListener("storage", onStorage)
      }
    },
  }
}

const drafts = new Map<string, SharedDraft>()

/** The draft of a session in this page: the same object for every composer of the session. */
export function sessionDraft(session: string): SharedDraft {
  let draft = drafts.get(session)
  if (!draft) {
    draft = createSharedDraft(session)
    drafts.set(session, draft)
  }
  return draft
}
