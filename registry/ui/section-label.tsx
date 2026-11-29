import type { ReactNode } from "react"
export function SectionLabel({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return <div data-slot="section-label" className="flex min-w-0 items-center justify-between gap-2 type-label type-eyebrow text-muted-foreground"><span className="min-w-0 wrap-break-word">{children}</span>{trailing && <span className="shrink-0">{trailing}</span>}</div>
}
