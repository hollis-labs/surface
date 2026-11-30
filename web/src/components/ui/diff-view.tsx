import * as React from "react"
import { cn } from "cn"
import { ArrowRight, FileInput, FileMinus, FilePen, FilePlus, type LucideIcon } from "lucide-react"

import { Identifier } from "@/components/ui/identifier"
import "./diff-view.css"
import {
  type DiffFile,
  type DiffFileStatus,
  type DiffHunk,
  type DiffLine,
  type DiffLineOp,
  type DiffRow,
  diffFileRows,
  diffFileStats,
  parseUnifiedDiff,
} from "./diff-view.data"

/**
 * A unified diff of one or more text files, computed elsewhere (a server, git) and given as data.
 * Surface's own.
 *
 * It draws no surface, border or scroller of its own: it flows in what holds it (a DialogBody, a
 * Card, a well, a pane), which scrolls. Files are separated by spacing and a hairline. Each file
 * has a one-row header: an icon (success for added, destructive for removed, neutral otherwise),
 * the path in monospace (old → new for a move), shortened in the middle so the file name stays
 * readable, the status as a word, and +added −removed at the far end. In a narrow container a
 * move's old path is a line of its own under the header ("from …"). Then an optional note, and
 * its lines. An added or removed line has a faint tint across the row; its +/− and its line number
 * carry the state in the tone colour, and the text stays in the foreground colour. The +/− reads
 * "Added line" or "Removed line" to assistive tech, after the line number and before the text.
 * Unchanged lines the hunks leave out are one quiet line ("12 unchanged lines"); they cannot be
 * opened, since the view is not given the full text. Long lines wrap, keeping their whitespace,
 * and continue under the line's first character after its indentation, never under the gutter; an
 * unbroken string breaks anywhere. In a narrow container (under 28rem) the gutter is
 * one number column: the new number, or the old one for a removed line. Line numbers, markers and
 * the quiet rows are left out when code is copied. A binary or too-large file is one muted line.
 *
 * The data (diff-view.data.ts, all exported from here):
 *
 *   DiffFile { path, oldPath?, status: "added" | "modified" | "removed" | "moved", hunks: DiffHunk[],
 *              binary?, tooLarge?, note?, oldLineCount?, newLineCount? }
 *   DiffHunk { oldStart, oldLines, newStart, newLines, lines: DiffLine[] }   (a unified diff's @@ header)
 *   DiffLine { op: "context" | "add" | "remove", text, oldLine?, newLine?, noNewline? }
 *
 * `oldPath` is the path before a move. `note` is a caption under the file's header. `noNewline`
 * marks a last line with no line break after it, drawn as "\ No newline at end of file" beneath
 * it. Line numbers are counted from the hunk's starts when a line has none. `oldLineCount` /
 * `newLineCount`, the whole file's length, are only for the count of unchanged lines after the
 * last hunk; without them that row is left out. A caller holding a unified diff as text (git diff,
 * diff -u) uses `parseUnifiedDiff(text)` to get `DiffFile[]`.
 */
function DiffView({ files, className, ...props }: React.ComponentProps<"div"> & { files: DiffFile[] }) {
  return (
    <div data-slot="diff-view" className={cn("@container/diff flex min-w-0 flex-col", className)} {...props}>
      {files.length === 0 ? (
        <p className="type-body text-muted-foreground">No changes.</p>
      ) : (
        files.map((file, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a path can repeat; the position cannot
          <DiffViewFile key={`${i}:${file.oldPath ?? ""}:${file.path}`} file={file} />
        ))
      )}
    </div>
  )
}

const STATUS: Record<DiffFileStatus, { word: string; icon: LucideIcon; tone: string }> = {
  added: { word: "Added", icon: FilePlus, tone: "text-success" },
  removed: { word: "Removed", icon: FileMinus, tone: "text-destructive" },
  modified: { word: "Modified", icon: FilePen, tone: "text-muted-foreground" },
  moved: { word: "Moved", icon: FileInput, tone: "text-muted-foreground" },
}

/** The one-line summary drawn instead of a file's lines, or undefined when it has lines to draw. */
function summaryOf(file: DiffFile): string | undefined {
  if (file.binary) return "Binary file, not shown"
  if (file.tooLarge) {
    const lines = file.newLineCount ?? file.oldLineCount
    return lines === undefined ? "Too large to show" : `Too large to show: ${lines.toLocaleString("en")} lines`
  }
  if (file.hunks.length > 0) return undefined
  if (file.status === "moved") return "Moved without changes"
  if (file.status === "added" || file.status === "removed") return "Empty file"
  return "No changes to the text"
}

/**
 * A path that shortens in the middle: its directories give way first, ending in an ellipsis, and
 * the file name is not cut. The whole path is its tooltip. Its parts are laid out by the row that
 * holds it (display: contents), so every directory part in a header gives way before any file
 * name. The name of the path a file was moved from (`from`) takes at most a third of the row.
 */
function DiffPath({ path, from }: { path: string; from?: boolean }) {
  const cut = path.lastIndexOf("/") + 1
  return (
    <span data-slot="diff-path" data-from={from ? "" : undefined} title={path} className={cn("contents", from && "text-muted-foreground")}>
      <Identifier className="contents">
        {cut > 0 && (
          <span data-slot="diff-path-dir" className="min-w-0 shrink-[100] truncate">
            {path.slice(0, cut)}
          </span>
        )}
        <span data-slot="diff-path-name" className={from ? "max-w-1/3 shrink-0 truncate" : "max-w-full shrink-0 wrap-anywhere"}>
          {path.slice(cut)}
        </span>
      </Identifier>
    </span>
  )
}

/** One file of a DiffView: its header, an optional note, then its lines (or a summary). */
function DiffViewFile({ file, className, ...props }: React.ComponentProps<"div"> & { file: DiffFile }) {
  const status = STATUS[file.status]
  const Icon = status.icon
  const { added, removed } = diffFileStats(file)
  const summary = summaryOf(file)
  const moved = file.status === "moved" && file.oldPath !== undefined && file.oldPath !== file.path
  return (
    <div
      role="group"
      aria-label={`${status.word}: ${moved ? `${file.oldPath} to ${file.path}` : file.path}`}
      data-slot="diff-file"
      data-status={file.status}
      className={cn("flex min-w-0 flex-col gap-1.5 border-border border-t py-3 first:border-t-0 first:pt-0 last:pb-0", className)}
      {...props}
    >
      <div data-slot="diff-file-header" className="flex min-w-0 items-center type-chrome">
        <Icon aria-hidden className={cn("mr-2 size-3.5 shrink-0", status.tone)} />
        {moved && (
          // In a narrow container the old path is a line of its own, under the header.
          <span className="contents @max-md/diff:hidden">
            <DiffPath path={file.oldPath ?? ""} from />
            <ArrowRight role="img" aria-label="to" className="mx-2 size-3.5 shrink-0 text-muted-foreground" />
          </span>
        )}
        <DiffPath path={file.path} />
        <span data-slot="diff-file-status" className="ml-2 shrink-0 text-muted-foreground">
          {status.word}
        </span>
        {(added > 0 || removed > 0) && !summary && (
          <span data-slot="diff-file-counts" className="ml-auto inline-flex shrink-0 gap-1.5 pl-3 type-identifier tabular-nums">
            {added > 0 && <span className="text-success">+{added}</span>}
            {removed > 0 && (
              <span className="text-destructive">
                {"−"}
                {removed}
              </span>
            )}
          </span>
        )}
      </div>
      {moved && (
        <p data-slot="diff-file-from" className="hidden min-w-0 type-label text-muted-foreground @max-md/diff:flex">
          <span className="mr-1 shrink-0">from</span>
          <DiffPath path={file.oldPath ?? ""} />
        </p>
      )}
      {file.note && (
        <p data-slot="diff-file-note" className="type-label text-muted-foreground">
          {file.note}
        </p>
      )}
      {summary ? (
        <p data-slot="diff-file-summary" className="type-body text-muted-foreground">
          {summary}
        </p>
      ) : (
        <div
          data-slot="diff-hunks"
          className="grid min-w-0 grid-cols-[max-content_max-content_max-content_minmax(0,1fr)] type-body type-identifier @max-md/diff:grid-cols-[max-content_max-content_minmax(0,1fr)]"
        >
          {diffFileRows(file).map((row, i) =>
            row.kind === "gap" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position
              <DiffQuietRow key={i} slot="diff-gap" lines={row.lines}>
                {row.lines === 1 ? "1 unchanged line" : `${row.lines.toLocaleString("en")} unchanged lines`}
              </DiffQuietRow>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position
              <React.Fragment key={i}>
                <DiffLineRow row={row} />
                {row.noNewline && <DiffQuietRow slot="diff-no-newline">{"\\ No newline at end of file"}</DiffQuietRow>}
              </React.Fragment>
            ),
          )}
        </div>
      )}
    </div>
  )
}

const LINE_TONE: Record<DiffLineOp, string> = {
  context: "",
  add: "bg-success/10",
  remove: "bg-destructive/10",
}

/**
 * A wrapped line continues under its first character that is not whitespace (up to 16 columns in):
 * a hanging indent the width of its own indentation, so the first line starts at the column's edge.
 */
function hang(text: string): React.CSSProperties | undefined {
  const indent = /^[ \t]*/.exec(text)?.[0] ?? ""
  const columns = Math.min(16, [...indent].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0))
  return columns ? { paddingInlineStart: `${columns}ch`, textIndent: `-${columns}ch` } : undefined
}

/**
 * One line: old number, new number, the +/− marker, and the text. In a narrow container one
 * number shows: the new one, or the old one for a removed line.
 */
function DiffLineRow({ row }: { row: Extract<DiffRow, { kind: "line" }> }) {
  const number = "select-none px-2 text-right tabular-nums"
  const tone = row.op === "add" ? "text-success" : row.op === "remove" ? "text-destructive" : "text-muted-foreground"
  return (
    <div data-slot="diff-line" data-op={row.op} className={cn("col-span-full grid grid-cols-subgrid", LINE_TONE[row.op])}>
      <span
        data-slot="diff-line-number"
        data-side="old"
        className={cn(number, tone, row.op !== "remove" && "@max-md/diff:hidden")}
      >
        {row.oldLine}
      </span>
      <span
        data-slot="diff-line-number"
        data-side="new"
        className={cn(number, tone, row.op === "remove" && "@max-md/diff:hidden")}
      >
        {row.newLine}
      </span>
      <span data-slot="diff-line-marker" className={cn("w-5 select-none text-center", tone)} />
      <span
        data-slot="diff-line-text"
        className="min-w-0 whitespace-pre-wrap wrap-anywhere pr-3 text-foreground"
        style={hang(row.text)}
      >
        {row.text}
      </span>
    </div>
  )
}

/** A quiet line in the text column, not part of the code: unchanged lines left out, or no newline. */
function DiffQuietRow({ slot, lines, children }: { slot: string; lines?: number; children: React.ReactNode }) {
  return (
    <div data-slot={slot} data-lines={lines} className="col-span-full grid select-none grid-cols-subgrid">
      <span className="-col-end-1 py-1 pr-3 type-label text-muted-foreground">{children}</span>
    </div>
  )
}

export { DiffView, DiffViewFile, diffFileRows, diffFileStats, parseUnifiedDiff }
export type { DiffFile, DiffFileStatus, DiffHunk, DiffLine, DiffLineOp, DiffRow }
