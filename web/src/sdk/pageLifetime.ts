// Transport lifetime of one document, independent of the event stream. Closing
// the stream when a local tab is hidden does not end that document's work.
type Departure = { page: string; seq: number }
const receipt = "surface.departedPage"

/**
 * Finish delivery even when a reload outruns a keepalive. The transport stores
 * only the departed document's opaque ID and last sequence, never window IDs,
 * content or settings. Never reuse a live ID from a duplicated tab.
 */
export async function openPageLifetime(
  finish: (departure: Departure, keepalive: boolean) => Promise<unknown>,
  leave: () => number | undefined,
) {
  try {
    const raw = sessionStorage.getItem(receipt)
    if (raw) {
      const { page, seq } = JSON.parse(raw)
      await finish({ page, seq }, false)
      if (sessionStorage.getItem(receipt) === raw) sessionStorage.removeItem(receipt)
    }
  } catch {
    // Storage may be disabled or the delivery interrupted.
  }

  const page = crypto.getRandomValues(new Uint32Array(4)).join("-")
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return
    const seq = leave()
    if (seq === undefined) return
    const release = { page, seq }
    try {
      sessionStorage.setItem(receipt, JSON.stringify(release))
    } catch {
      // Still send the release if the browser disallows storage.
    }
    void finish(release, true).catch(() => {})
  })
  return page
}
