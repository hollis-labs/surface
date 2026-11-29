import type { ReactNode } from "react"
export function KeyValueStrip({ items, density = "default" }: { items: { id: string; label: ReactNode; value: ReactNode }[]; density?: "default" | "compact" }) {
  return <dl data-slot="key-value-strip" data-density={density} className={`flex min-w-0 flex-wrap ${density === "compact" ? "gap-x-3 gap-y-1" : "gap-x-5 gap-y-2"}`}>
    {items.map(item => <div key={item.id} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt className="type-label text-muted-foreground">{item.label}</dt><dd className="min-w-0 type-body wrap-break-word">{item.value}</dd></div>)}
  </dl>
}
