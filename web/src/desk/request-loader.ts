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
    dispose() {
      disposed = true
      controller?.abort()
    },
  }
}

/** A source of requests: the module that serves it (none: the core's own), its name for an error,
 * and how to load it. */
export interface RequestSource {
  name: string
  module?: string
  load: (signal: AbortSignal) => Promise<void>
}

/**
 * The sources this app has: the core's, and each module's only when the app composes that module.
 * A module the app does not have is not available here: it is not asked, and so never shows as
 * failed. `modules` undefined (the app's manifest is not known) keeps every source.
 */
export function availableSources(all: RequestSource[], modules: readonly string[] | undefined): RequestSource[] {
  if (!modules) return all
  return all.filter((s) => !s.module || modules.includes(s.module))
}
