import * as React from "react"
import { cn } from "cn"

/**
 * Highlighted code as lines of tokens, each with a role the theme colours (keyword, string, number,
 * comment, function, type). Whoever highlighted it (a server, highlight.js) only says what each
 * piece is; the colours are the palette's, so light, dark and every palette follow. Nothing here
 * is HTML from elsewhere: tokens are text.
 *
 * `CodeTokens` is the lines alone, for a `pre` of the caller's own (a Markdown code block's
 * CodeOutput). `CodeLines` is a framed block with line numbers and the cited lines marked, for a
 * reference's preview or record.
 */

type CodeTokenRole = "keyword" | "string" | "number" | "comment" | "function" | "type" | "plain"

interface CodeToken {
  text: string
  role?: CodeTokenRole
}

const roleClass: Record<CodeTokenRole, string> = {
  keyword: "text-code-keyword",
  string: "text-code-string",
  number: "text-code-number",
  comment: "text-code-comment italic",
  function: "text-code-function",
  type: "text-code-type",
  plain: "",
}

function Tokens({ tokens }: { tokens: readonly CodeToken[] }) {
  return (
    <>
      {tokens.map((t, i) =>
        t.role && t.role !== "plain" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: tokens of one line have no identity but their place
          <span key={i} data-role={t.role} className={roleClass[t.role]}>
            {t.text}
          </span>
        ) : (
          t.text
        ),
      )}
    </>
  )
}

/** Lines of tokens, one per line, for a `pre`/`code` of the caller's. */
function CodeTokens({ lines }: { lines: readonly (readonly CodeToken[])[] }) {
  return (
    <>
      {lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line's place is its identity
        <React.Fragment key={i}>
          <Tokens tokens={line} />
          {i < lines.length - 1 ? "\n" : null}
        </React.Fragment>
      ))}
    </>
  )
}

/**
 * A framed block of highlighted code: line numbers from `start`, the cited lines (`mark`, inclusive)
 * tinted with a bar at their edge. `maxLines` clips it for a preview; the frame scrolls otherwise.
 */
function CodeLines({
  lines,
  start = 1,
  mark,
  lineNumbers = true,
  maxLines,
  label = "Code",
  className,
  ...props
}: Omit<React.ComponentProps<"pre">, "children"> & {
  lines: readonly (readonly CodeToken[])[]
  start?: number
  /** The cited lines, inclusive, numbered as the file numbers them. */
  mark?: readonly [number, number]
  lineNumbers?: boolean
  maxLines?: number
  label?: string
}) {
  const shown = maxLines ? lines.slice(0, maxLines) : lines
  const width = String(start + shown.length - 1).length
  return (
    <pre
      data-slot="code-lines"
      tabIndex={0}
      aria-label={label}
      className={cn(
        "m-0 min-w-0 overflow-auto rounded-md bg-well py-2 font-mono type-meta text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <code className="block min-w-max">
        {shown.map((line, i) => {
          const n = start + i
          const marked = Boolean(mark && n >= mark[0] && n <= mark[1])
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a line's place is its identity
              key={i}
              data-line={n}
              data-marked={marked || undefined}
              className={cn(
                "block border-l-2 border-transparent pr-3 pl-2.5 whitespace-pre",
                marked && "border-code-mark-edge bg-code-mark",
              )}
            >
              {lineNumbers ? (
                <span
                  aria-hidden="true"
                  className="mr-3 inline-block text-right text-code-comment select-none"
                  style={{ width: `${width}ch` }}
                >
                  {n}
                </span>
              ) : null}
              <Tokens tokens={line} />
            </span>
          )
        })}
      </code>
    </pre>
  )
}

export { CodeLines, CodeTokens, type CodeToken, type CodeTokenRole }
