// A web page's card: its title, site, a line about it and its image, when the app can find them.
// The page never fetches another site itself; an app may provide a previewer (setLinkPreviewer),
// such as a server that reads the page's Open Graph tags. Without one the card shows the address.
import { useEffect, useState } from "react"

export interface LinkPreview {
  title?: string
  site?: string
  description?: string
  /** An image for the page (its og:image), loaded only when the previewer gives one. */
  image?: string
}

export type LinkPreviewer = (url: string) => Promise<LinkPreview | null>

let previewer: LinkPreviewer | null = null
const cache = new Map<string, Promise<LinkPreview | null>>()
const LIMIT = 200

/** Install (or with null, remove) the app's link previewer. */
export function setLinkPreviewer(fn: LinkPreviewer | null): () => void {
  previewer = fn
  cache.clear()
  return () => {
    if (previewer === fn) setLinkPreviewer(null)
  }
}

function lookup(url: string): Promise<LinkPreview | null> {
  if (!previewer) return Promise.resolve(null)
  const hit = cache.get(url)
  if (hit) return hit
  const p = previewer(url).catch(() => null)
  cache.set(url, p)
  void p.then((v) => {
    if (!v) cache.delete(url)
  })
  while (cache.size > LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
  return p
}

/** The host and path of an address, for a card with nothing better to say. */
export function siteOf(url: string): { host: string; path: string } {
  try {
    const u = new URL(url)
    return { host: u.host.replace(/^www\./, ""), path: `${u.pathname}${u.search}`.replace(/\/$/, "") }
  } catch {
    return { host: url, path: "" }
  }
}

/** The page's card for an address: the previewer's answer when it comes, the address until then. */
export function useLinkPreview(url: string | undefined): LinkPreview | null {
  const [state, setState] = useState<{ url?: string; value: LinkPreview | null }>({ value: null })
  useEffect(() => {
    if (!url) return
    let live = true
    void lookup(url).then((value) => live && setState({ url, value }))
    return () => {
      live = false
    }
  }, [url])
  return state.url === url ? state.value : null
}
