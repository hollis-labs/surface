// The approved role sizes are supported values, not legacy debt. New fixtures must
// use only this contract and have zero defects. Existing non-role values can only shrink.
export const roleSizes = new Set(["10px", "11px", "12px", "13px", "15px", "20px"])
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

// Text under the opt-in Foundation preview boundary is judged by `measure` against that boundary's own type
// roles; `compare` above never sees it. What `measure` could not accept
// is reported here, so an unintended size inside the preview still fails the audit. Nothing is allowed outside
// the boundary, and shipped palettes nested inside a preview still meet `roleSizes`.
export function foundationFailures(foundation, label) {
  return (foundation?.unexpected ?? []).map(
    (size) => `${label}: Foundation text size ${size} is not one of the Foundation type roles`,
  )
}
