import type { ReactNode } from "react"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "cn"

/** Put the reader and any adjacent navigation inside one inline-size container.
 * The cover and the body then share their column widths and breakpoints. */
const tracks =
  "mx-auto grid w-full max-w-[118.75rem] grid-cols-[minmax(0,1fr)] gap-y-5.5 px-4 @[761px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] @[761px]:gap-x-[1.5625rem] @[761px]:px-[clamp(1.375rem,3cqw,3.625rem)] @[1121px]:grid-cols-[minmax(0,1.52fr)_minmax(0,1fr)] @[1121px]:gap-x-[clamp(1.5rem,3.7cqw,4.875rem)]"

export function IllustratedColumns({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div data-slot="illustrated-columns" className={cn(tracks, "items-start pt-5.5 pb-12")}>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
      <div className="flex min-w-0 flex-col gap-6">{aside}</div>
    </div>
  )
}

export interface IllustratedCoverProps {
  title: string
  caption: string
  icon?: ReactNode
  /** Decorative artwork only. All identifying information must also appear as text. */
  image?: string
  summary?: string
  actions?: readonly { label: string; icon: ReactNode; onSelect: () => void; disabled?: boolean }[]
  onBack?: () => void
}

/** Full-width opening for an illustrated record. Reserve the summary lines
 * against the available text measure so sibling records retain their footing. */
export function IllustratedCover({ title, caption, icon, image, summary, actions, onBack }: IllustratedCoverProps) {
  const label =
    "flex items-center gap-2.25 font-mono text-xs leading-caption font-[550] tracking-caption text-chart-2 uppercase [&_svg]:size-4.5"
  return (
    <section
      data-slot="illustrated-cover"
      className="relative isolate grid min-h-[11.875rem] items-center overflow-hidden border-b border-border bg-card @[761px]:min-h-[13.6875rem]"
    >
      {image && (
        <div className="absolute inset-y-0 right-0 left-[10%] -z-10 @[761px]:left-[32%]">
          <img src={image} alt="" className="absolute size-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-r/srgb from-card to-image-scrim/40 @[761px]:to-transparent @[761px]:to-[86%]" />
        </div>
      )}
      <div className={cn(tracks, "items-center gap-y-3 py-5 @[761px]:gap-y-5.5 @[761px]:py-4.5")}>
        <div className="min-w-0">
          {onBack ? (
            <Button variant="ghost" onClick={onBack}>
              <ArrowLeft />
              {caption}
            </Button>
          ) : (
            <div className={label}>
              {icon}
              {caption}
            </div>
          )}
          <h1
            title={title}
            tabIndex={-1}
            className="mt-2.5 font-display text-cover-sm leading-cover font-extrabold tracking-cover wrap-anywhere text-foreground uppercase text-shadow-lg @[761px]:text-cover dark:text-on-image"
          >
            {title}
          </h1>
          {summary && (
            <div className="@container/summary mt-2.5 text-intro @[761px]:text-intro-md @[1121px]:text-intro-lg">
              <p
                title={summary}
                className="line-clamp-3 min-h-[3lh] font-editorial leading-intro text-balance wrap-anywhere text-shadow-md @[28em]/summary:min-h-[2lh]"
              >
                {summary}
              </p>
            </div>
          )}
        </div>
        {!!actions?.length && (
          <div className="flex flex-wrap gap-2.25 @[761px]:justify-self-end">
            {actions.map((action) => (
              <Button
                key={action.label}
                aria-label={action.label}
                title={action.label}
                size="icon-tall"
                variant="cover"
                disabled={action.disabled}
                onClick={action.onSelect}
              >
                {action.icon}
              </Button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
