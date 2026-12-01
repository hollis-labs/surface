import { isWordChar, matches, trimTrailing } from "../scan-utils.ts"
import type { RefHit, RefKind } from "../types.ts"

export const FORGE_PR_KIND = "forge.pr"
export const FORGE_COMMIT_KIND = "forge.commit"

// Priority above generic URLs (100) so GitHub pull request and commit links become typed chips.
export const FORGE_PR_PRIORITY = 110
export const FORGE_COMMIT_PRIORITY = 110

export type ForgeHost = "github" | "gitlab" | "gitea"
export type ForgeRefType = "pr" | "commit"

export interface RepoRef {
  host: ForgeHost
  owner: string
  name: string
}

export interface PrRef {
  repo: RepoRef
  number: number
}

const HOSTS = new Map<string, { host: ForgeHost; pr: string; commit: string }>([
  ["github.com", { host: "github", pr: "pull", commit: "commit" }],
  ["gitlab.com", { host: "gitlab", pr: "-/merge_requests", commit: "-/commit" }],
  ["codeberg.org", { host: "gitea", pr: "pulls", commit: "commit" }],
])

export const KNOWN_HOSTS: readonly ForgeHost[] = ["github", "gitlab", "gitea"]
const SHA = /^[0-9a-f]{7,40}$/

export function repoCanonical(r: RepoRef): string {
  return `${r.host}:${r.owner}/${r.name}`
}

export function prCanonical(p: PrRef): string {
  return `${repoCanonical(p.repo)}#${p.number}`
}

export function commitCanonical(r: RepoRef, sha: string): string {
  return `${repoCanonical(r)}@${sha.toLowerCase()}`
}

export function parseRepoCanonical(c: string): RepoRef | null {
  const m = /^(github|gitlab|gitea):([\w.-]+)\/([\w.-]+)$/.exec(c)
  return m ? { host: m[1] as ForgeHost, owner: m[2], name: m[3] } : null
}

export function parsePrCanonical(c: string): PrRef | null {
  const m = /^(.+)#(\d+)$/.exec(c)
  const repo = m ? parseRepoCanonical(m[1]) : null
  return m && repo ? { repo, number: Number(m[2]) } : null
}

export function parseCommitCanonical(c: string): { repo: RepoRef; sha: string } | null {
  const i = c.lastIndexOf("@")
  if (i < 0) return null
  const repo = parseRepoCanonical(c.slice(0, i))
  const sha = c.slice(i + 1)
  return repo && SHA.test(sha) ? { repo, sha } : null
}

export function repoLabel(r: RepoRef): string {
  return `${r.host === "github" ? "" : `${r.host}:`}${r.owner}/${r.name}`
}

export const shortSha = (sha: string): string => sha.slice(0, 7)

export function repoUrl(r: RepoRef): string | undefined {
  for (const [domain, spec] of HOSTS) {
    if (spec.host === r.host) return `https://${domain}/${r.owner}/${r.name}`
  }
  return undefined
}

export function prUrl(p: PrRef): string | undefined {
  const base = repoUrl(p.repo)
  const spec = [...HOSTS.values()].find((s) => s.host === p.repo.host)
  return base && spec ? `${base}/${spec.pr}/${p.number}` : undefined
}

export function commitUrl(r: RepoRef, sha: string): string | undefined {
  const base = repoUrl(r)
  const spec = [...HOSTS.values()].find((s) => s.host === r.host)
  return base && spec ? `${base}/${spec.commit}/${sha}` : undefined
}

export function forgeUrlFor(kind: string, canonical: string): string | undefined {
  if (kind === FORGE_PR_KIND) {
    const p = parsePrCanonical(canonical)
    return p ? prUrl(p) : undefined
  }
  if (kind === FORGE_COMMIT_KIND) {
    const c = parseCommitCanonical(canonical)
    return c ? commitUrl(c.repo, c.sha) : undefined
  }
  return undefined
}

export interface ParsedForgeUrl {
  type: ForgeRefType
  canonical: string
}

/** Parse a forge web URL (already trimmed of trailing punctuation). Unknown sub-pages return null. */
export function parseForgeUrl(url: string): ParsedForgeUrl | null {
  const m = /^https?:\/\/(?:www\.)?([a-z0-9.-]+)\/([\w.-]+)\/([\w.-]+)((?:\/[\w.%~+-]+)*)\/?(?:[?#].*)?$/i.exec(url)
  if (!m) return null
  const spec = HOSTS.get(m[1].toLowerCase())
  if (!spec) return null
  const repo: RepoRef = { host: spec.host, owner: m[2], name: m[3].replace(/\.git$/, "") }
  const rest = m[4]
  const pr = new RegExp(`^/${spec.pr}/(\\d+)(?:/.*)?$`).exec(rest)
  if (pr) return { type: "pr", canonical: prCanonical({ repo, number: Number(pr[1]) }) }
  const co = new RegExp(`^/${spec.commit}/([0-9a-f]{7,40})$`, "i").exec(rest)
  if (co) return { type: "commit", canonical: commitCanonical(repo, co[1]) }
  return null
}

/**
 * Repositories whose bare name with a number is read as a pull request in chat (`app#41` for
 * `example-org/app#41`), from the Cite config file's `repo_shortcuts`: `owner/name` entries
 * (a list, or one string, comma or space separated). Only these names are read, so `issue#12` and `C#` stay plain text.
 * A name listed under two owners is ambiguous and is not read at all.
 */
export type RepoShortcuts = () => string | readonly string[] | undefined

interface ShortcutTable {
  re: RegExp | null
  owners: Map<string, string>
}

const NAME_OK = /^[A-Za-z0-9][\w.-]{0,99}$/
const OWNER_OK = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/

export function parseRepoShortcuts(spec: string | readonly string[] | undefined): Map<string, string> {
  const owners = new Map<string, string>()
  const ambiguous = new Set<string>()
  const entries = typeof spec === "string" ? spec.split(/[\s,]+/) : (spec ?? [])
  for (const raw of entries) {
    const [owner, name, extra] = raw.trim().split("/")
    if (extra !== undefined || !owner || !name || !OWNER_OK.test(owner) || !NAME_OK.test(name)) continue
    const key = name
    const prior = owners.get(key)
    if (prior !== undefined && prior !== owner) ambiguous.add(key)
    owners.set(key, owner)
  }
  for (const key of ambiguous) owners.delete(key)
  return owners
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function shortcutTable(spec: string | readonly string[] | undefined): ShortcutTable {
  const owners = parseRepoShortcuts(spec)
  const names = [...owners.keys()].sort((a, b) => b.length - a.length).map(escapeRe)
  return { owners, re: names.length ? new RegExp(`(?:${names.join("|")})#(\\d{1,5})`, "g") : null }
}

const FILE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|go|py|rs|md|json|ya?ml|toml|css|html|sh|txt|sql|lock|log|svg|png)$/i
const HOST_PREFIX = `(?:(${KNOWN_HOSTS.join("|")}):)?`
const REPO_PART = "([A-Za-z0-9][A-Za-z0-9-]{0,38})\\/([A-Za-z0-9][\\w.-]{0,99})"
const PR_SHORTHAND_RE = new RegExp(`${HOST_PREFIX}${REPO_PART}#(\\d{1,7})`, "g")
const COMMIT_SHORTHAND_RE = new RegExp(`${HOST_PREFIX}${REPO_PART}@([0-9a-fA-F]{7,40})`, "g")
const FORGE_URL_RE = new RegExp(
  `https?:\\/\\/(?:www\\.)?(?:${[...HOSTS.keys()].map((d) => d.replace(/\./g, "\\.")).join("|")})\\/[^\\s<>"'\`]{1,512}`,
  "gi",
)

function boundedBefore(text: string, start: number): boolean {
  const b = text[start - 1]
  return !(
    isWordChar(b) ||
    b === "/" ||
    b === "\\" ||
    b === "." ||
    b === "-" ||
    b === ":" ||
    b === "@" ||
    b === "#" ||
    b === "~"
  )
}

function boundedAfter(text: string, end: number): boolean {
  const a = text[end]
  return !(isWordChar(a) || a === "/" || a === "\\" || a === "-")
}

const validName = (n: string): boolean => !n.endsWith(".") && !FILE_EXT.test(n)

function urlHits(text: string, type: ForgeRefType): RefHit[] {
  if (!text.includes("://")) return []
  const out: RefHit[] = []
  for (const m of matches(FORGE_URL_RE, text)) {
    const end = trimTrailing(text, m.index, m.index + m[0].length)
    const parsed = parseForgeUrl(text.slice(m.index, end))
    if (parsed?.type === type) out.push({ start: m.index, end, canonical: parsed.canonical })
  }
  return out
}

function prShorthand(text: string): RefHit[] {
  if (!text.includes("#") || !text.includes("/")) return []
  const out: RefHit[] = []
  for (const m of matches(PR_SHORTHAND_RE, text)) {
    const end = m.index + m[0].length
    if (!boundedBefore(text, m.index) || !boundedAfter(text, end) || !validName(m[3])) continue
    const host = (m[1] as ForgeHost | undefined) ?? "github"
    out.push({
      start: m.index,
      end,
      canonical: prCanonical({ repo: { host, owner: m[2], name: m[3] }, number: Number(m[4]) }),
    })
  }
  return out
}

function shortcutPrs(text: string, table: ShortcutTable): RefHit[] {
  if (!table.re || !text.includes("#")) return []
  const out: RefHit[] = []
  for (const m of matches(table.re, text)) {
    const end = m.index + m[0].length
    if (!boundedBefore(text, m.index) || !boundedAfter(text, end)) continue
    const written = m[0].slice(0, m[0].indexOf("#"))
    const owner = table.owners.get(written)
    if (!owner) continue
    out.push({
      start: m.index,
      end,
      canonical: prCanonical({ repo: { host: "github", owner, name: written }, number: Number(m[1]) }),
    })
  }
  return out
}

function commitShorthand(text: string): RefHit[] {
  if (!text.includes("@") || !text.includes("/")) return []
  const out: RefHit[] = []
  for (const m of matches(COMMIT_SHORTHAND_RE, text)) {
    const end = m.index + m[0].length
    if (!boundedBefore(text, m.index) || !boundedAfter(text, end) || !validName(m[3])) continue
    // A pure-digit token is a version or number, not a commit hash.
    if (/^\d+$/.test(m[4])) continue
    const host = (m[1] as ForgeHost | undefined) ?? "github"
    out.push({
      start: m.index,
      end,
      canonical: commitCanonical({ host, owner: m[2], name: m[3] }, m[4]),
    })
  }
  return out
}

export function createForgeKinds(opts: { repoShortcuts?: RepoShortcuts } = {}): RefKind[] {
  // Re-read at every scan (a setting changes live); parsed again only when it changed.
  let seen: string | readonly string[] | undefined
  let table: ShortcutTable = { owners: new Map(), re: null }
  const shortcuts = () => {
    const spec = opts.repoShortcuts?.()
    if (spec !== seen) {
      seen = spec
      table = shortcutTable(spec)
    }
    return table
  }
  return [
    {
      id: FORGE_PR_KIND,
      label: "Pull request",
      icon: "git-pull-request",
      priority: FORGE_PR_PRIORITY,
      scan: (text) => [...urlHits(text, "pr"), ...prShorthand(text), ...shortcutPrs(text, shortcuts())],
      chipLabel(ref) {
        const p = parsePrCanonical(ref.canonical)
        return p ? `${repoLabel(p.repo)}#${p.number}` : ref.canonical
      },
      open(ref) {
        const href = forgeUrlFor(FORGE_PR_KIND, ref.canonical)
        return href ? { type: "external", href } : { type: "none" }
      },
    },
    {
      id: FORGE_COMMIT_KIND,
      label: "Commit",
      icon: "git-commit-horizontal",
      priority: FORGE_COMMIT_PRIORITY,
      scan: (text) => [...urlHits(text, "commit"), ...commitShorthand(text)],
      chipLabel(ref) {
        const c = parseCommitCanonical(ref.canonical)
        return c ? `${repoLabel(c.repo)}@${shortSha(c.sha)}` : ref.canonical
      },
      open(ref) {
        const href = forgeUrlFor(FORGE_COMMIT_KIND, ref.canonical)
        return href ? { type: "external", href } : { type: "none" }
      },
    },
  ]
}
