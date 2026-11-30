/**
 * The data a DiffView draws, and the pure code around it: parsing a unified diff into files and
 * hunks, counting a file's changes, and laying a file out as the rows the view draws (changed and
 * context lines, and one row for each run of unchanged lines that the hunks leave out).
 * No markup and no styles, so it runs anywhere (a server, a test, a worker). Surface's own.
 */

/** What a line does: kept as it was, added, or removed. */
export type DiffLineOp = "context" | "add" | "remove"

/** One line of a hunk. */
export interface DiffLine {
  op: DiffLineOp
  /** The line's text, without the leading " ", "+" or "-" and without its line break. */
  text: string
  /** Its number in the old file (context and remove lines). Counted from the hunk's start when absent. */
  oldLine?: number
  /** Its number in the new file (context and add lines). Counted from the hunk's start when absent. */
  newLine?: number
  /** The line is the last of its file and has no line break after it ("\ No newline at end of file"). */
  noNewline?: boolean
}

/**
 * One hunk, as in a unified diff's `@@ -oldStart,oldLines +newStart,newLines @@`. A side with no
 * lines (oldLines or newLines 0) has its start at the line the hunk follows, 0 at the top of the
 * file, as `diff -u` and git write it.
 */
export interface DiffHunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: DiffLine[]
}

/** How a file changed. A moved file may also have hunks (moved and edited). */
export type DiffFileStatus = "added" | "modified" | "removed" | "moved"

/** One file's change. */
export interface DiffFile {
  /** The file's path: the new path for a move, the old one for a removed file. */
  path: string
  /** The path it was moved from (status "moved"). */
  oldPath?: string
  status: DiffFileStatus
  /** In order, not overlapping. An added file is one hunk of add lines; a removed file one of remove lines. */
  hunks: DiffHunk[]
  /** Not text: a one-line summary is drawn instead of lines. */
  binary?: boolean
  /** Too large to show: a one-line summary is drawn instead of lines. */
  tooLarge?: boolean
  /** A muted one-line caption under the file's header, such as "Only editable fields shown". */
  note?: string
  /**
   * The whole file's length in lines, before (oldLineCount) and after (newLineCount). Optional:
   * with either one, the view says how many unchanged lines follow the last hunk; without both it
   * cannot know, and draws nothing there. A too-large file's summary also names it.
   */
  oldLineCount?: number
  newLineCount?: number
}

/** What a file's body is drawn as, top to bottom. */
export type DiffRow =
  | { kind: "line"; op: DiffLineOp; text: string; oldLine?: number; newLine?: number; noNewline?: boolean }
  /** A run of unchanged lines the hunks leave out, drawn collapsed as one row. */
  | { kind: "gap"; lines: number }

/** The number of lines added and removed in a file. */
export function diffFileStats(file: DiffFile): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const hunk of file.hunks)
    for (const line of hunk.lines) {
      if (line.op === "add") added++
      else if (line.op === "remove") removed++
    }
  return { added, removed }
}

/** The last line a hunk's side covers; for a side with no lines, the line it follows. */
const sideEnd = (start: number, count: number) => (count > 0 ? start + count - 1 : start)
/** The lines before a hunk's side starts. */
const sideBefore = (start: number, count: number) => (count > 0 ? start - 1 : start)

/**
 * A file laid out as rows: each hunk's lines, numbered (a line's own numbers when given, else
 * counted from the hunk's starts), with a gap row for the unchanged lines before the first hunk,
 * between hunks and, when the file's length is known, after the last. A gap of no lines is left
 * out. The gaps are counted on the old file's side (the new side's agrees for a valid diff); the
 * one after the last hunk uses newLineCount when given, else oldLineCount.
 */
export function diffFileRows(file: DiffFile): DiffRow[] {
  const rows: DiffRow[] = []
  const gap = (lines: number) => {
    if (lines > 0) rows.push({ kind: "gap", lines })
  }
  let previous: DiffHunk | undefined
  for (const hunk of file.hunks) {
    const before = sideBefore(hunk.oldStart, hunk.oldLines)
    gap(previous ? before - sideEnd(previous.oldStart, previous.oldLines) : before)
    let oldLine = hunk.oldLines > 0 ? hunk.oldStart : hunk.oldStart + 1
    let newLine = hunk.newLines > 0 ? hunk.newStart : hunk.newStart + 1
    for (const line of hunk.lines) {
      const row: DiffRow = { kind: "line", op: line.op, text: line.text }
      if (line.op !== "add") {
        row.oldLine = line.oldLine ?? oldLine
        oldLine = row.oldLine + 1
      }
      if (line.op !== "remove") {
        row.newLine = line.newLine ?? newLine
        newLine = row.newLine + 1
      }
      if (line.noNewline) row.noNewline = true
      rows.push(row)
    }
    previous = hunk
  }
  if (previous) {
    if (file.newLineCount !== undefined) gap(file.newLineCount - sideEnd(previous.newStart, previous.newLines))
    else if (file.oldLineCount !== undefined) gap(file.oldLineCount - sideEnd(previous.oldStart, previous.oldLines))
  }
  return rows
}

/** A path as git quotes one with unusual characters ("a/sp\303\251c"), unquoted; any other path as it is. */
function unquote(path: string): string {
  if (!(path.length >= 2 && path.startsWith('"') && path.endsWith('"'))) return path
  const bytes: number[] = []
  const body = path.slice(1, -1)
  const escapes: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 }
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === "\\" && i + 1 < body.length) {
      const next = body[i + 1]
      if (/[0-7]/.test(next)) {
        const octal = body.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next
        bytes.push(Number.parseInt(octal, 8))
        i += octal.length
        continue
      }
      if (next in escapes) {
        bytes.push(escapes[next])
        i++
        continue
      }
    }
    bytes.push(...new TextEncoder().encode(c))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** A path from a `---`/`+++` line: no timestamp after a tab, unquoted; null for /dev/null. */
function headerPath(raw: string, prefix: "a/" | "b/"): string | null {
  const name = unquote(raw.split("\t")[0].trimEnd())
  if (name === "/dev/null") return null
  return name.startsWith(prefix) ? name.slice(prefix.length) : name
}

interface Draft {
  oldPath?: string | null
  newPath?: string | null
  added?: boolean
  removed?: boolean
  renamed?: boolean
  binary?: boolean
  headerSeen?: boolean
  hunks: DiffHunk[]
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/**
 * Files and hunks from a unified diff: `git diff` output (renames, new and deleted files, binary
 * files) or plain `diff -u` output, one file or several. Lines are numbered on both sides. A
 * hunk is read by its header's counts, so a removed line that itself starts with "--" is still a
 * line. "\ No newline at end of file" marks the line before it (`noNewline`). Text outside a file
 * (a commit message, say) is ignored. Hunks with no file header before them make one file with an empty path. The a/ and b/
 * prefixes git writes are taken off the paths.
 */
export function parseUnifiedDiff(text: string): DiffFile[] {
  const lines = text.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l))
  if (lines.at(-1) === "") lines.pop()
  const files: DiffFile[] = []
  // The file being read; a holder, so the closures below and the loop see the same one.
  const current: { draft: Draft | null } = { draft: null }
  const finish = () => {
    const d = current.draft
    if (!d) return
    current.draft = null
    const oldPath = d.oldPath ?? undefined
    const newPath = d.newPath ?? undefined
    const added = d.added || (d.oldPath === null && d.newPath !== null)
    const removed = d.removed || (d.newPath === null && d.oldPath !== null)
    const path = (removed ? (oldPath ?? newPath) : (newPath ?? oldPath)) ?? ""
    const moved = !added && !removed && (d.renamed || (!!oldPath && !!newPath && oldPath !== newPath))
    const file: DiffFile = {
      path,
      status: added ? "added" : removed ? "removed" : moved ? "moved" : "modified",
      hunks: d.hunks,
    }
    if (moved && oldPath) file.oldPath = oldPath
    if (d.binary) file.binary = true
    files.push(file)
  }
  const start = (): Draft => {
    finish()
    current.draft = { hunks: [] }
    return current.draft
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith("diff --git ")) {
      const d = start()
      // The paths again, for a file with no --- and +++ lines (a pure move, a mode change, binary).
      const m = line.match(/^diff --git ("?a\/.*?"?) ("?b\/.*"?)$/)
      if (m) {
        d.oldPath = headerPath(m[1], "a/")
        d.newPath = headerPath(m[2], "b/")
      }
      continue
    }
    if (line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) {
      const open = current.draft
      const d = open && !open.headerSeen && open.hunks.length === 0 ? open : start()
      d.oldPath = headerPath(line.slice(4), "a/")
      d.newPath = headerPath(lines[i + 1].slice(4), "b/")
      d.headerSeen = true
      i++
      continue
    }
    const hunk = line.match(HUNK)
    if (hunk) {
      const d = current.draft ?? start()
      const h: DiffHunk = {
        oldStart: Number(hunk[1]),
        oldLines: hunk[2] === undefined ? 1 : Number(hunk[2]),
        newStart: Number(hunk[3]),
        newLines: hunk[4] === undefined ? 1 : Number(hunk[4]),
        lines: [],
      }
      let oldLeft = h.oldLines
      let newLeft = h.newLines
      let oldLine = h.oldLines > 0 ? h.oldStart : h.oldStart + 1
      let newLine = h.newLines > 0 ? h.newStart : h.newStart + 1
      while ((oldLeft > 0 || newLeft > 0) && i + 1 < lines.length) {
        const body = lines[i + 1]
        const op = body[0]
        if (op === "\\") {
          const last = h.lines.at(-1)
          if (last) last.noNewline = true
          i++
          continue
        }
        // An empty line is a context line whose leading space was trimmed (some tools do).
        if ((op === " " || body === "") && oldLeft > 0 && newLeft > 0) {
          h.lines.push({ op: "context", text: body.slice(1), oldLine: oldLine++, newLine: newLine++ })
          oldLeft--
          newLeft--
        } else if (op === "-" && oldLeft > 0) {
          h.lines.push({ op: "remove", text: body.slice(1), oldLine: oldLine++ })
          oldLeft--
        } else if (op === "+" && newLeft > 0) {
          h.lines.push({ op: "add", text: body.slice(1), newLine: newLine++ })
          newLeft--
        } else break // the hunk is shorter than its header says: stop at what is not one of its lines
        i++
      }
      // The marker after the hunk's last line.
      if (lines[i + 1]?.startsWith("\\")) {
        const last = h.lines.at(-1)
        if (last) last.noNewline = true
        i++
      }
      d.hunks.push(h)
      continue
    }
    const d = current.draft
    if (!d) continue
    if (line.startsWith("new file mode")) d.added = true
    else if (line.startsWith("deleted file mode")) d.removed = true
    else if (line.startsWith("rename from ")) {
      d.oldPath = unquote(line.slice("rename from ".length))
      d.renamed = true
    } else if (line.startsWith("rename to ")) {
      d.newPath = unquote(line.slice("rename to ".length))
      d.renamed = true
    } else if (line.startsWith("GIT binary patch")) d.binary = true
    else {
      const binary = line.match(/^Binary files (.+) and (.+) differ$/)
      if (binary) {
        d.binary = true
        if (d.oldPath === undefined) d.oldPath = headerPath(binary[1], "a/")
        if (d.newPath === undefined) d.newPath = headerPath(binary[2], "b/")
      }
    }
  }
  finish()
  return files
}
