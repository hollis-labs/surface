import type { ReactNode } from "react"
export function MetaLine({ items, wrap = true }: { items: ReactNode[]; wrap?: boolean }) {
  return <div data-slot="meta-line" className={`flex min-w-0 items-center gap-x-2 gap-y-1 type-meta text-muted-foreground ${wrap ? "flex-wrap" : "overflow-hidden"}`}>
    {items.map((item, index) => <span key={index} className="min-w-0 wrap-break-word">{item}</span>)}
  </div>
}
