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
 * Each file is a header (its status as an icon and a word, its path, old → new for a move, and
 * +added −removed) above a well of its hunks. Unchanged lines the hunks leave out show as one row
 * each ("12 unchanged lines"); they cannot be opened, since the view is not given the full text.
 * A changed line is marked by more than its tint: a + or − column whose generated text reads
 * "Added line" or "Removed line" to assistive tech, and old and new line-number columns. Numbers
 * and markers are left out when code is copied. Long lines wrap with a hanging indent beside the
 * number columns, so nothing scrolls sideways at any width. A binary or too-large file is one line
 * of summary. The view has no scroller of its own: it takes its content's height, and whatever
 * holds it (a DialogBody, a pane) scrolls.
 *
 * The data (diff-view.data.ts, all exported from here):
 *
 *   DiffFile { path, oldPath?, status: "added" | "modified" | "removed" | "moved", hunks: DiffHunk[],
 *              binary?, tooLarge?, oldLineCount?, newLineCount? }
 *   DiffHunk { oldStart, oldLines, newStart, newLines, lines: DiffLine[] }   (a unified diff's @@ header)
 *   DiffLine { op: "context" | "add" | "remove", text, oldLine?, newLine? }
 *
 * `oldPath` is the path before a move. Line numbers are counted from the hunk's starts when a
 * line has none. `oldLineCount`/`newLineCount`, the whole file's length, are only for the count of
 * unchanged lines after the last hunk; without them that row is left out. A caller holding a
 * unified diff as text (git diff, diff -u) uses `parseUnifiedDiff(text)` to get `DiffFile[]`.
 */
function DiffView({ files, className, ...props }: React.ComponentProps<"div"> & { files: DiffFile[] }) {
  return (
    <div data-slot="diff-view" className={cn("flex min-w-0 flex-col gap-4", className)} {...props}>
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
  moved: { word: "Moved", icon: FileInput, tone: "text-info" },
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

/** A path that may break after each "/" before it breaks anywhere else. */
function breakable(path: string): React.ReactNode {
  return path.split("/").map((part, i, parts) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a segment is its position
    <React.Fragment key={i}>
      {part}
      {i < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </React.Fragment>
  ))
}

/** One file of a DiffView: its header, then its hunks (or a summary). */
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
      className={cn("flex min-w-0 flex-col gap-1.5", className)}
      {...props}
    >
      <div data-slot="diff-file-header" className="flex min-w-0 items-baseline gap-2 type-chrome">
        <span className={cn("inline-flex shrink-0 items-center gap-1 self-start", status.tone)}>
          <Icon aria-hidden className="size-3.5 shrink-0" />
          {status.word}
        </span>
        <span className="min-w-0 flex-1 wrap-anywhere">
          {moved && (
            <>
              <span className="text-muted-foreground">
                <Identifier>{breakable(file.oldPath ?? "")}</Identifier>
              </span>{" "}
              <ArrowRight role="img" aria-label="to" className="inline size-3.5 align-middle text-muted-foreground" />{" "}
            </>
          )}
          <Identifier>{breakable(file.path)}</Identifier>
        </span>
        {(added > 0 || removed > 0) && !summary && (
          <span data-slot="diff-file-counts" className="inline-flex shrink-0 gap-1.5 type-identifier tabular-nums">
            {added > 0 && <span className="text-success">+{added}</span>}
            {removed > 0 && <span className="text-destructive">{"\u2212"}{removed}</span>}
          </span>
        )}
      </div>
      {summary ? (
        <p data-slot="diff-file-summary" className="rounded-md bg-muted/40 px-3 py-1.5 type-body text-muted-foreground">
          {summary}
        </p>
      ) : (
        <div
          data-slot="diff-hunks"
          className="grid min-w-0 grid-cols-[max-content_max-content_max-content_minmax(0,1fr)] rounded-md bg-muted/40 py-1 type-body type-identifier"
        >
          {diffFileRows(file).map((row, i) =>
            row.kind === "gap" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position
              <DiffGapRow key={i} lines={row.lines} />
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position
              <DiffLineRow key={i} row={row} />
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
const MARKER_TONE: Record<DiffLineOp, string> = {
  context: "",
  add: "text-success",
  remove: "text-destructive",
}

/** One line: old number, new number, the +/− marker, and the text, wrapping with a hanging indent. */
function DiffLineRow({ row }: { row: Extract<DiffRow, { kind: "line" }> }) {
  const number = "select-none px-2 text-right tabular-nums text-muted-foreground"
  return (
    <div data-slot="diff-line" data-op={row.op} className={cn("col-span-full grid grid-cols-subgrid", LINE_TONE[row.op])}>
      <span data-slot="diff-line-number" data-side="old" className={number}>
        {row.oldLine}
      </span>
      <span data-slot="diff-line-number" data-side="new" className={number}>
        {row.newLine}
      </span>
      <span data-slot="diff-line-marker" className={cn("w-5 select-none text-center", MARKER_TONE[row.op])} />
      <span data-slot="diff-line-text" className="min-w-0 whitespace-pre-wrap wrap-anywhere pr-3 pl-4 -indent-4">
        {row.text}
      </span>
    </div>
  )
}

/** A run of unchanged lines the hunks leave out, as one row. */
function DiffGapRow({ lines }: { lines: number }) {
  return (
    <div data-slot="diff-gap" data-lines={lines} className="col-span-full my-1 grid select-none grid-cols-subgrid bg-muted type-label text-muted-foreground first:mt-0 last:mb-0">
      <span aria-hidden className="col-span-3 select-none py-0.5 text-center">
        {"⋯"}
      </span>
      <span className="py-0.5 pr-3">{lines === 1 ? "1 unchanged line" : `${lines.toLocaleString("en")} unchanged lines`}</span>
    </div>
  )
}

export { DiffView, DiffViewFile, diffFileRows, diffFileStats, parseUnifiedDiff }
export type { DiffFile, DiffFileStatus, DiffHunk, DiffLine, DiffLineOp, DiffRow }
