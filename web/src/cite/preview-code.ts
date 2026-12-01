import type { RefPreview } from "./core/index.ts"

/**
 * A text preview as the code visual: numbered lines, the cited ones marked with ▌, at most
 * `max` of them (what the card's code box holds with one line more), and a last line that says
 * what is not shown.
 */
export function previewCode(p: RefPreview, max = 5): string {
  const lines = p.lines ?? []
  const start = p.start ?? 1
  // Show from the cited lines when there are any, with what came before them up to the bound.
  const from = p.markStart ? Math.max(0, Math.min(p.markStart - start, lines.length) - 1) : 0
  const shown = lines.slice(from, from + max)
  const last = start + from + shown.length - 1
  const width = String(last).length
  const out = shown.map((l, i) => {
    const n = start + from + i
    const marked = p.markStart !== undefined && n >= p.markStart && n <= (p.markEnd ?? p.markStart)
    return `${marked ? "▌" : " "}${String(n).padStart(width)}  ${l}`
  })
  const more = p.total ? p.total - last : undefined
  if (more && more > 0) out.push(`  … ${more} more line${more === 1 ? "" : "s"}`)
  else if (p.truncated || from + shown.length < lines.length) out.push("  …")
  return out.join("\n")
}
