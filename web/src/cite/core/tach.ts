import type { RefRegistry } from "./registry.ts"
import type { RefIdentity } from "./types.ts"

/** Decode the protocol once; selected kinds own service aliases and ID validation. */
export function parseTachHref(href: string | undefined, registry: RefRegistry): RefIdentity | null {
  const m = /^tach:\/{0,2}([A-Za-z][A-Za-z0-9_-]{0,31})\/(.+)$/i.exec((href ?? "").trim())
  if (!m) return null
  let rest: string
  try {
    rest = decodeURIComponent(m[2]).trim()
  } catch {
    return null
  }
  if (!rest) return null
  for (const kind of registry.list()) {
    const canonical = kind.parseTach?.(m[1].toLowerCase(), rest)
    if (canonical) return { kind: kind.id, canonical }
  }
  return null
}
