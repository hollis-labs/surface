import { isWordChar, matches } from "./scan-utils.ts"
import type { RefHit, RefKind } from "./types.ts"

export function createPrefixKind(id: string, label: string, icon: string, prefix: string, re: RegExp): RefKind {
  return {
    id,
    label,
    icon,
    priority: 88,
    chipLabel: (ref) => `${prefix}:${ref.canonical}`,
    open: () => ({ type: "none" }),
    scan(text) {
      const hits: RefHit[] = []
      for (const m of matches(re, text)) {
        const before = text[m.index - 1]
        if (isWordChar(before) || before === "/" || before === "." || before === "-") continue
        const end = m.index + m[0].length
        const canonical = text.slice(m.index + prefix.length + 1, end)
        if (!canonical || isWordChar(text[end]) || text[end] === "/") continue
        hits.push({ start: m.index, end, canonical })
      }
      return hits
    },
  }
}
