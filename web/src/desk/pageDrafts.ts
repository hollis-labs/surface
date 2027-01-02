import { openPageLifetime } from "../sdk/pageLifetime"
import { ApiError, call, onConnection } from "../sdk/runtime"

type Report = { page: string; seq: number; dirty?: string[]; composing?: string[]; panel?: boolean }
// Retry transient delivery failures even when the event stream stays healthy.
const retryDelays = [250, 1000, 4000] as const

function post(drafts: Report, keepalive = false) {
  return call("POST", "/api/desk/actions", { type: "drafts", drafts }, { keepalive })
}

/** One reporter per document. A paused stream or a suspended body still owns its draft. */
export async function startPageDrafts() {
  // A field being typed and a staged module change can coexist. Neither
  // cancelling the field nor a background save releases the other owner.
  const staged = new Set<string>()
  const inline = new Set<string>()
  const dirty = new Set<string>()
  const composing = new Set<string>() // the empty id denotes the agent panel
  let seq = 0
  let left = false
  let pending = false
  let timer: number | undefined
  const page = await openPageLifetime(post, () => {
    if (left || !(dirty.size || composing.size || pending)) return
    left = true
    window.clearTimeout(timer)
    return ++seq
  })
  const protect = (event: BeforeUnloadEvent) => event.preventDefault()

  function send(attempt = 0) {
    if (left) return
    window.clearTimeout(timer)
    if (dirty.size) window.addEventListener("beforeunload", protect)
    else window.removeEventListener("beforeunload", protect)
    const report = {
      page,
      seq: ++seq,
      dirty: [...dirty],
      composing: [...composing].filter(Boolean),
      panel: composing.has(""),
    }
    pending = true
    void post(report)
      .then(() => {
        if (seq === report.seq) pending = false
      })
      .catch((error) => {
        if (left || seq !== report.seq || attempt >= retryDelays.length) return
        if (error instanceof ApiError && error.status < 500 && error.status !== 429) return
        timer = window.setTimeout(() => send(attempt + 1), retryDelays[attempt])
      })
  }

  function set(kind: "dirty" | "composing" | "inline", id: string, value: boolean) {
    const items = kind === "composing" ? composing : kind === "inline" ? inline : staged
    if (items.has(id) === value) return
    if (value) items.add(id)
    else items.delete(id)
    if (kind !== "composing") {
      const unsaved = staged.has(id) || inline.has(id)
      if (dirty.has(id) === unsaved) return
      if (unsaved) dirty.add(id)
      else dirty.delete(id)
    }
    send()
  }

  // The desk can close or replace a window even while its body is suspended.
  function retain(windows: readonly { id: string }[]) {
    let removed = false
    for (const items of [dirty, composing, staged, inline]) {
      for (const id of items) {
        if (id && !windows.some((w) => w.id === id)) {
          items.delete(id)
          removed = true
        }
      }
    }
    if (removed) send()
  }

  onConnection((up) => {
    if (up && (dirty.size || composing.size || pending)) send()
  })
  return { set, retain, dirty }
}
