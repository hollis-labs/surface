/** Each pane owns a read. An ignored AbortSignal must not let a late reply change the pane. */
export type ReadState<K, T> = { key: K; phase: "loading" | "ready" | "error"; value?: T; error?: unknown }
export function createKeyedRead<K, T>(load: (key: K, signal: AbortSignal) => Promise<T>) {
  let state: ReadState<K, T> | undefined
  let controller: AbortController | undefined
  const listeners = new Set<() => void>()
  function publish(next: typeof state) {
    state = next
    for (const listener of listeners) listener()
  }
  async function select(key: K) {
    controller?.abort()
    const request = new AbortController()
    controller = request
    const value = state && Object.is(key, state.key) ? state.value : undefined
    publish({ key, phase: "loading", value })
    try {
      const data = await load(key, request.signal)
      if (!request.signal.aborted) publish({ key, phase: "ready", value: data })
    } catch (error) {
      if (!request.signal.aborted) publish({ key, phase: "error", value, error })
    }
  }
  return {
    select,
    refresh: () => (state ? select(state.key) : Promise.resolve()),
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    clear() {
      controller?.abort()
      publish(undefined)
    },
    dispose() {
      controller?.abort()
      listeners.clear()
      state = undefined
    },
  }
}
