import type { ReactNode } from "react"

export interface ActivityBin {
  /** Unique interval name, in display order. */
  label: string
  value: number
}

/** A compact count series. Bins share a scale and remain distinguishable when empty.
 * The caller supplies localized units, range and selection controls. */
export function ActivityHistogram({
  label,
  bins,
  summary,
  actions,
}: {
  label: string
  bins: readonly ActivityBin[]
  summary: ReactNode
  actions?: ReactNode
}) {
  const values = bins.map(({ value }) => (Number.isFinite(value) && value > 0 ? value : 0))
  const maximum = values.reduce((max, value) => Math.max(max, value), 1)
  return (
    <section
      data-slot="activity-histogram"
      className="min-w-0 rounded-xl border border-plot-border bg-plot-surface px-4.5 py-3.75 shadow-lift"
    >
      <div className="flex min-h-6.5 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 type-chrome wrap-anywhere text-foreground">{summary}</div>
        {actions}
      </div>
      <div
        role="img"
        aria-label={[label, ...bins.map(({ label }, i) => label + " " + values[i])].join(", ")}
        className="mt-1.5 flex h-9.25 items-end gap-1 overflow-x-auto"
      >
        {bins.map(({ label }, i) => (
          <span
            key={label}
            title={label + " · " + values[i]}
            className="min-w-1 flex-1 rounded-xs bg-plot-bar data-empty:opacity-25 forced-colors:forced-color-adjust-none forced-colors:bg-[CanvasText]"
            data-empty={values[i] === 0 || undefined}
            style={{ height: values[i] ? 10 + (22 * values[i]) / maximum : 3 }}
          />
        ))}
      </div>
    </section>
  )
}
