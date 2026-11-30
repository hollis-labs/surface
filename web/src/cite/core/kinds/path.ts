import { type Machines, parseMachines } from "../machines.ts"
import { isWordChar, matches, trimTrailing } from "../scan-utils.ts"
import type { RefHit, RefKind } from "../types.ts"

// Segments never contain "/", so the repeated group is unambiguous. The
// pattern is anchored and applied once per whitespace-delimited token: an
// unanchored global scan retries from every offset of a long run of path
// characters and goes quadratic. A segment may hold letters and digits of any
// script. Optional `:line[:col]` or `:line-end` suffix, as in `foo.ts:42:7` or `foo.ts:10-20`.
const SEG = "[\\p{L}\\p{N}\\p{M}_.@+%-]+"
const LOC = "(?::\\d{1,6}(?::\\d{1,4}|-\\d{1,6})?)?"
const PATH = new RegExp(`^(?:~|\\.{1,2})?\\/?${SEG}(?:\\/${SEG})+\\/?${LOC}`, "u")
// A path on a remote Files place: `remote:<id>/<path>`.
const REMOTE = new RegExp(`^remote:[a-z0-9][a-z0-9-]{0,39}(?:\\/${SEG})+\\/?${LOC}`, "u")
// An absolute path on a named machine: `<machine>:/<path>`. One-letter names are drive letters.
const MACHINE = new RegExp(`^([A-Za-z0-9][A-Za-z0-9._-]{1,62}):((?:\\/${SEG})+)\\/?${LOC}`, "u")

const TOKEN = /[\p{L}\p{N}\p{M}_.@+%~/:-]+/gu

const ABS_ROOTS = new Set([
  "home",
  "srv",
  "tmp",
  "etc",
  "var",
  "usr",
  "opt",
  "mnt",
  "Users",
  "root",
  "bin",
  "dev",
  "proc",
  "run",
  "workspace",
  "workspaces",
  "app",
  "data",
  "Volumes",
])
const REPO_DIRS = new Set([
  "apps",
  "src",
  "lib",
  "libs",
  "cmd",
  "internal",
  "pkg",
  "docs",
  "plugins",
  "packages",
  "scripts",
  "test",
  "tests",
  "components",
  "pages",
  "hooks",
  "public",
  "config",
  "migrations",
  "web",
  "gui",
  "server",
  "api",
  "modules",
  "core",
  "registry",
])
const EXT = /\.[\p{L}][\p{L}\p{N}]{0,7}$/u
const DOMAIN_FIRST = /^[A-Za-z0-9-]+\.(com|org|net|io|dev|ai|app|co|me|sh|gg)$/i

export type PathStyle = "home" | "absolute" | "relative" | "repo" | "remote" | "machine"

/** A path on this machine or a remote place: the Files module resolves it. */
export const PATH_KIND = "path"
/** A path relative to somewhere unknown (a repository): detected and copied, not resolved. */
export const RELATIVE_PATH_KIND = "path.relative"

function classify(body: string): PathStyle | null {
  const trimmedSlash = body.replace(/\/$/, "")
  const dir = body.endsWith("/")
  const segs = trimmedSlash.split("/")
  const hasExt = EXT.test(segs[segs.length - 1])
  if (segs.some((s) => s === "")) {
    // Only a leading "" (absolute) is legitimate.
    if (!(segs[0] === "" && segs.slice(1).every((s) => s !== ""))) return null
  }
  if (body.startsWith("~")) {
    return body.startsWith("~/") && segs.length >= 2 ? "home" : null
  }
  if (body.startsWith("/")) {
    const parts = segs.slice(1)
    if (parts.length < 2) return null
    return ABS_ROOTS.has(parts[0]) || hasExt ? "absolute" : null
  }
  if (body.startsWith("./") || body.startsWith("../")) {
    const parts = segs.filter((s) => s !== "." && s !== "..")
    return parts.length >= 1 && (hasExt || dir || parts.length >= 2) ? "relative" : null
  }
  if (DOMAIN_FIRST.test(segs[0])) return null
  if (hasExt && !/^\d+\.\d+/.test(segs[segs.length - 1])) return "repo"
  if (segs.length >= 2 && REPO_DIRS.has(segs[0]) && !/^\d+$/.test(segs[segs.length - 1])) return "repo"
  return null
}

interface PathHit extends RefHit {
  style: PathStyle
}

/** The line selector at the end of a path: `:12`, `:12:4` or `:12-20`. */
function splitLoc(raw: string): { body: string; meta: Record<string, number> } {
  const m = /^(.*?)(?::(\d{1,6})(?::(\d{1,4})|-(\d{1,6}))?)?$/su.exec(raw)
  const meta: Record<string, number> = {}
  if (!m) return { body: raw, meta }
  if (m[2]) meta.line = Number(m[2])
  if (m[3]) meta.col = Number(m[3])
  if (m[4] && Number(m[4]) >= Number(m[2])) meta.end = Number(m[4])
  return { body: m[1], meta }
}

/** `<machine>:/abs` with the machine by its canonical name when the settings know it. */
function machineCanonical(machine: string, abs: string, machines: Machines): string {
  return `${machines.lookup(machine) ?? machine}:${abs}`
}

function scanPaths(text: string, machines: Machines): PathHit[] {
  const hits: PathHit[] = []
  for (const tok of matches(TOKEN, text)) {
    if (!tok[0].includes("/")) continue
    const remote = tok[0].startsWith("remote:")
    const onMachine = !remote ? MACHINE.exec(tok[0]) : null
    const m = onMachine ?? (remote ? REMOTE : PATH).exec(tok[0])
    if (!m) continue
    const start = tok.index
    const before = text[start - 1]
    if (
      isWordChar(before) ||
      before === "/" ||
      before === "." ||
      before === ":" ||
      before === "@" ||
      before === "~" ||
      before === "-" ||
      before === "#"
    )
      continue
    const end = trimTrailing(text, start, start + m[0].length)
    const raw = text.slice(start, end)
    if (onMachine) {
      const { body, meta } = splitLoc(raw.slice(onMachine[1].length + 1))
      const abs = body.replace(/\/$/, "")
      if (!abs.startsWith("/") || abs.split("/").length < 2) continue
      // A name the settings do not list is read only when what follows is plainly a path, so
      // "Note:/x" stays text; the server then says the machine is unknown.
      if (!machines.lookup(onMachine[1]) && classify(abs) !== "absolute") continue
      hits.push({
        start,
        end,
        canonical: machineCanonical(onMachine[1], abs, machines),
        meta: { style: "machine", ...meta },
        style: "machine",
      })
      continue
    }
    const { body: rest, meta } = splitLoc(raw.slice(remote ? "remote:".length : 0))
    const body = (remote ? "remote:" : "") + rest
    const style = remote ? "remote" : classify(body)
    if (!style) continue
    hits.push({ start, end, canonical: body.replace(/\/$/, "") || body, meta: { style, ...meta }, style })
  }
  return hits
}

/**
 * A whole string that is one file reference, spaces allowed: what an inline code span holds when
 * a path cannot be written bare (`` `/data/My Report.md` ``, `` `worker-2:/data/a b.md:12` ``).
 * Absolute, home and machine paths only; nothing else is read from code.
 */
export function parseFileRef(
  text: string,
  machines: Machines = parseMachines(),
): { canonical: string; meta: Record<string, string | number> } | null {
  const t = text.trim()
  if (!t || t.length > 1024 || /[\n\t]/.test(t) || t.includes("\0")) return null
  const mm = /^([A-Za-z0-9][A-Za-z0-9._-]{1,62}):(\/.*)$/su.exec(t)
  const { body, meta } = splitLoc(mm ? mm[2] : t)
  const path = body.replace(/\/$/, "")
  if (/\/\/|^\/$|(^|\/)\.\.?(\/|$)/.test(path)) return null
  if (mm) {
    if (path.split("/").length < 2) return null
    return { canonical: machineCanonical(mm[1], path, machines), meta: { style: "machine", ...meta } }
  }
  if (path.startsWith("~/") && path.length > 2) return { canonical: path, meta: { style: "home", ...meta } }
  if (path.startsWith("/") && path.split("/").length >= 3)
    return { canonical: path, meta: { style: "absolute", ...meta } }
  return null
}

/** The file's name, its machine before it when it names one, and the cited line or range after it. */
const chipLabel: RefKind["chipLabel"] = (ref, raw) => {
  const base = ref.canonical.split("/").pop() || ref.canonical
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]{1,62}):\//.exec(ref.canonical)
  const named = m && m[1] !== "remote" ? `${m[1]}:${base}` : base
  const line = ref.meta?.line
  const end = ref.meta?.end
  const at = line === undefined ? "" : end !== undefined ? `:${line}-${end}` : `:${line}`
  return named ? `${named}${at}` : raw
}

/** Two kinds from one scan: paths Files can look up, and relative ones it cannot. */
export function createPathKinds(opts: { machines?: () => Machines } = {}): RefKind[] {
  const machines = () => opts.machines?.() ?? parseMachines()
  const kind = (id: string, label: string, keep: (s: PathStyle) => boolean, priority: number): RefKind => ({
    id,
    label,
    icon: "file",
    priority,
    scan: (text) =>
      scanPaths(text, machines())
        .filter((h) => keep(h.style))
        .map(({ style: _style, ...h }) => h),
    chipLabel,
    open: (ref) => ({ type: "copy", text: ref.canonical }),
  })
  return [
    kind(PATH_KIND, "File path", (s) => s === "home" || s === "absolute" || s === "remote" || s === "machine", 40),
    kind(RELATIVE_PATH_KIND, "Relative path", (s) => s === "relative" || s === "repo", 39),
  ]
}
