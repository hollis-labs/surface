import { isWordChar, matches, trimTrailing } from "../scan-utils.ts"
import type { RefHit, RefKind } from "../types.ts"

// The artifacts service's references, from the Cite config file's artifacts_url and
// preview_domain (read at each scan): an artifact by id (`artifact:seat/<seat>/<date>-<slug>`,
// with an optional /vN or /latest and a file), a URL of the service's own (/a/… and /fs/…), and a
// live preview's address (`https://<name>.<preview domain>/`, with the page cited). Nothing here
// names a host.

export const ARTIFACT_KIND = "artifact"
export const ARTIFACT_PREVIEW_KIND = "artifact.preview"

export interface ArtifactSettings {
  /** The service's public URL. */
  url?: string
  /** The parent domain of its live previews. */
  previewDomain?: string
}

const SLUG = "\\d{4}-\\d{2}-\\d{2}-[a-z0-9][a-z0-9-]{0,79}"
const ID = `(?:(?:seat|project)\\/[a-z0-9][a-z0-9-]{0,63}\\/${SLUG}|shared\\/${SLUG})(?:\\/(?:v[1-9][0-9]{0,6}|latest)(?:\\/[^\\s<>"'\`]{1,512})?)?`
const ARTIFACT_ID_RE = new RegExp(`artifact:(${ID})`, "g")
const URL_RE = /https?:\/\/[^\s<>"`]{1,2048}/g
const PREVIEW_NAME = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/

const base = (s?: string) => (s ?? "").trim().replace(/\/+$/, "")

function urlHits(text: string, keep: (u: URL, raw: string) => RefHit | null): RefHit[] {
  if (!text.includes("://")) return []
  const out: RefHit[] = []
  for (const m of matches(URL_RE, text)) {
    if (isWordChar(text[m.index - 1])) continue
    const end = trimTrailing(text, m.index, m.index + m[0].length)
    const raw = text.slice(m.index, end)
    let u: URL
    try {
      u = new URL(raw)
    } catch {
      continue
    }
    const hit = keep(u, raw)
    if (hit) out.push({ ...hit, start: m.index, end })
  }
  return out
}

/** What a live preview's address adds to its root: path, query and fragment; "" for the bare root. */
function previewRest(u: URL): string {
  if ((u.pathname === "/" || u.pathname === "") && !u.search && !u.hash) return ""
  return (u.pathname || "/") + u.search + u.hash
}

/** A live preview reference's name, and the cited path after it ("" for the root). */
export function splitPreview(canonical: string): { name: string; rest: string } {
  const i = canonical.indexOf("/")
  return i < 0 ? { name: canonical, rest: "" } : { name: canonical.slice(0, i), rest: canonical.slice(i) }
}

/** A short name for an artifact reference: its file, or its slug without the date. */
export function artifactLabel(canonical: string): string {
  let path = canonical
  try {
    if (/^https?:\/\//.test(canonical)) path = new URL(canonical).pathname.replace(/^\/(a|fs)\//, "")
  } catch {}
  const parts = path.split("/").filter(Boolean)
  const vi = parts.findIndex((p) => /^v\d+$|^latest$/.test(p))
  const file = vi >= 0 ? parts.slice(vi + 1).join("/") : ""
  if (file) return file.split("/").pop() || file
  const slug = parts.find((p) => /^\d{4}-\d{2}-\d{2}-/.test(p))
  if (slug) return slug.slice(11)
  return parts[parts.length - 1] ?? canonical
}

export function createArtifactKinds(settings: () => ArtifactSettings = () => ({})): RefKind[] {
  return [
    {
      id: ARTIFACT_KIND,
      label: "Artifact",
      icon: "package",
      // Above generic URLs (100): the service's own links are artifacts.
      priority: 105,
      scan(text) {
        const s = settings()
        const svc = base(s.url)
        if (!svc) return []
        const hits: RefHit[] = []
        if (text.includes("artifact:")) {
          for (const m of matches(ARTIFACT_ID_RE, text)) {
            if (isWordChar(text[m.index - 1])) continue
            const end = trimTrailing(text, m.index, m.index + m[0].length)
            hits.push({ start: m.index, end, canonical: text.slice(m.index + "artifact:".length, end) })
          }
        }
        hits.push(
          ...urlHits(text, (_u, raw) =>
            raw.startsWith(`${svc}/a/`) || raw.startsWith(`${svc}/fs/`) ? { start: 0, end: 0, canonical: raw } : null,
          ),
        )
        return hits
      },
      chipLabel: (ref) => artifactLabel(ref.canonical),
      open(ref) {
        const svc = base(settings().url)
        if (/^https?:\/\//.test(ref.canonical)) return { type: "external", href: ref.canonical }
        return svc ? { type: "external", href: `${svc}/a/${ref.canonical}` } : { type: "none" }
      },
    },
    {
      id: ARTIFACT_PREVIEW_KIND,
      label: "Live preview",
      icon: "radio",
      priority: 105,
      scan(text) {
        const domain = (settings().previewDomain ?? "")
          .trim()
          .toLowerCase()
          .replace(/^\.+|\.+$/g, "")
        if (!domain) return []
        return urlHits(text, (u) => {
          const host = u.hostname.toLowerCase()
          if (!host.endsWith(`.${domain}`)) return null
          const name = host.slice(0, -domain.length - 1)
          if (!PREVIEW_NAME.test(name)) return null
          // The page cited, not only the preview: its path, query and fragment ride in the id
          // after the name (myapp/folio/?a=1#b), so each cited page opens where it was cited.
          // A bare root keeps the name alone, as before.
          const rest = previewRest(u)
          return { start: 0, end: 0, canonical: name + rest, meta: { host, path: rest } }
        })
      },
      chipLabel: (ref) => {
        const { name, rest } = splitPreview(ref.canonical)
        const host = String(ref.meta?.host ?? name)
        const path = rest.replace(/[?#].*$/, "")
        return path && path !== "/" ? host + path : host
      },
      open(ref) {
        const domain = (settings().previewDomain ?? "").trim()
        const { name, rest } = splitPreview(ref.canonical)
        return domain ? { type: "external", href: `https://${name}.${domain}${rest || "/"}` } : { type: "none" }
      },
    },
  ]
}
