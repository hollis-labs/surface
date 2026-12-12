import { useSyncExternalStore } from "react"
import { call, onConnection, onEvent } from "../sdk/runtime"

const listeners = new Set<() => void>()
let snapshot = { subjects: new Set<string>() as ReadonlySet<string>, ready: false, setSettled }
let generation = 0
let stop: (() => void) | undefined

async function refresh() {
  const current = ++generation
  let ids: string[]
  try {
    ids = await call<string[]>("GET", "/api/attend/settled")
  } catch (error) {
    if (current === generation && !snapshot.ready) {
      snapshot = { ...snapshot, ready: true }
      for (const notify of listeners) notify()
    }
    throw error
  }
  if (current !== generation) return
  snapshot = { subjects: new Set(ids), ready: true, setSettled }
  for (const notify of listeners) notify()
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  if (!stop) {
    const reload = () => {
      void refresh().catch(() => {})
    }
    const off = onEvent("attend.settled", reload)
    const reconnect = onConnection((up) => {
      if (up) reload()
    })
    stop = () => {
      off()
      reconnect()
    }
    reload()
  }
  return () => {
    listeners.delete(notify)
    if (!listeners.size) {
      stop?.()
      stop = undefined
      generation++
    }
  }
}

export function useSettlement() {
  return useSyncExternalStore(subscribe, () => snapshot)
}
export function useSettledSubjects() {
  return useSettlement().subjects
}

export async function setSettled(subject: string, settled: boolean) {
  await call("PUT", "/api/attend/settled", { subject, settled })
  // Apply only the key this write committed. A refresh that started before it
  // may still contain the previous value.
  generation++
  const next = new Set(snapshot.subjects)
  if (settled) next.add(subject)
  else next.delete(subject)
  snapshot = { subjects: next, ready: true, setSettled }
  for (const notify of listeners) notify()
  void refresh().catch(() => {})
}
