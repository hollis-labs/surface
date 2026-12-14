// The approved role sizes are supported values, not legacy debt: the type roles of the theme at the root
// size (meta and label 12, chrome 13, body 14, reading 16, title 17, heading 24). New fixtures must
// use only this contract and have zero defects. Existing non-role values can only shrink.
export const roleSizes = new Set(["12px", "13px", "14px", "16px", "17px", "24px"])
export const roleFaces = new Set([
  '"CaskaydiaMono Nerd Font", "JetBrainsMono Nerd Font", "JetBrains Mono", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  '"Inter Variable", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
])

export function compare(actual, expected, label) {
  const errors = []
  for (const [key, value] of Object.entries(actual)) {
    const old = expected[key] ?? { sizes: [], faces: [], issues: {} }
    for (const [kind, approved] of [["sizes", roleSizes], ["faces", roleFaces]]) {
      for (const v of value[kind]) {
        if (!approved.has(v) && !old[kind].includes(v)) errors.push(`${label} ${key}: new ${kind} ${v}`)
      }
    }
    for (const [issue, count] of Object.entries(value.issues)) {
      if (count > (old.issues[issue] || 0)) errors.push(`${label} ${key}: ${issue} ${count} > ${old.issues[issue] || 0}`)
    }
  }
  return errors
}
