/** Independent, bounded request sources; refreshes share one in-flight batch. */
export function createRequestLoader(
  sources: { load: (signal: AbortSignal) => Promise<void> }[],
  onFailure: (failed: number[]) => void,
  onSettled: () => void,
  timeoutMs = 8000,
) {
  const failed = new Set<number>()
  let active: Promise<void> | undefined
  let controller: AbortController | undefined
  let disposed = false
  return {
    refresh(): Promise<void> {
      if (disposed) return Promise.resolve()
      if (active) return active
      controller = new AbortController()
      const signal = controller.signal
      const timer = setTimeout(() => controller?.abort(), timeoutMs)
      active = Promise.all(
        sources.map(async (source, index) => {
          try {
            await source.load(signal)
            failed.delete(index)
          } catch {
            failed.add(index)
          }
          if (!disposed) onFailure([...failed])
        }),
      ).then(() => {
        clearTimeout(timer)
        active = undefined
        controller = undefined
        if (!disposed) onSettled()
      })
      return active
    },
    /** An event/action during a load must get a subsequent snapshot, not that stale batch. */
    async invalidate(): Promise<void> {
      if (active) await active
      return this.refresh()
    },
    dispose() {
      disposed = true
      controller?.abort()
    },
  }
}
