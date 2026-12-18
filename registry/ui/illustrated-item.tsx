import type { ReactNode } from "react"
import { Check, ChevronRight, Plus } from "lucide-react"
import { Button as BaseButton } from "@base-ui/react/button"
import { Button } from "@/components/ui/button"
import { cn } from "cn"

export interface IllustratedItemProps {
  variant: "row" | "thumbnail" | "banner" | "tile" | "feature"
  title: string
  detail?: string
  caption?: string
  icon?: ReactNode
  image?: string
  /** Focal point within an image. A scale above one zooms a wide image to a crop. */
  crop?: { x: number; y: number; scale?: number }
  meta?: ReactNode
  trailing?: ReactNode
  current?: boolean
  disabled?: boolean
  onSelect: () => void
}

function Artwork({ image, crop }: Pick<IllustratedItemProps, "image" | "crop">) {
  if (!image) return null
  const { x = 50, y = 50, scale = 1 } = crop ?? {}
  return scale > 1 ? (
    <img
      alt=""
      src={image}
      className="absolute -z-10 min-h-full max-w-none object-cover"
      style={{ width: scale * 100 + "%", left: x + "%", top: y + "%", transform: "translate(-" + x + "%,-" + y + "%)" }}
    />
  ) : (
    <img
      alt=""
      src={image}
      className="absolute inset-0 -z-10 size-full object-cover"
      style={{ objectPosition: x + "% " + y + "%" }}
    />
  )
}

const frames = {
  row: "min-h-14.5 gap-3.25 rounded-none border-0 border-border px-1 py-3 text-foreground not-last:border-b hover:bg-muted/30",
  thumbnail:
    "min-h-17 gap-2.75 bg-foreground/3 px-2.5 py-1 text-muted-foreground hover:bg-accent aria-[current=page]:bg-accent [@media(min-height:951px)]:min-h-19",
  banner: "min-h-17.5 gap-2.5 border-on-image/15 px-3.25 py-2 [@media(min-height:951px)]:min-h-21",
  tile: "h-[6.4375rem] items-end border-on-image/15 p-3 [@media(min-height:951px)]:h-[clamp(6.25rem,15vh,8.875rem)]",
  feature: "min-h-50 items-end justify-between gap-2 rounded-lg border-on-image/15 p-5.5",
}
const titles = {
  row: "font-bold",
  thumbnail: "text-intro leading-tight font-[615] tracking-cover",
  banner: "font-display text-banner leading-cover font-extrabold uppercase text-shadow-md",
  tile: "font-display text-tile leading-none font-extrabold tracking-tile uppercase text-shadow-md",
  feature: "font-display text-feature leading-feature font-extrabold uppercase",
}

/** A single, focusable destination. All artwork is decorative and optional.
 * Use row for a directory, thumbnail for a collection with activity, or one
 * of the three edge-to-edge treatments for a named destination. */
export function IllustratedItem({
  variant,
  title,
  detail,
  caption,
  icon,
  meta,
  image,
  crop,
  trailing,
  current,
  disabled,
  onSelect,
}: IllustratedItemProps) {
  const row = variant === "row"
  const thumb = variant === "thumbnail"
  const poster = !row && !thumb
  return (
    <BaseButton
      data-slot="illustrated-item"
      data-layout={variant}
      title={title}
      aria-current={current ? "page" : undefined}
      onClick={onSelect}
      disabled={disabled}
      className={
        "text-listing " +
        cn(
          "relative isolate flex w-full min-w-0 shrink-0 items-center justify-start overflow-hidden rounded-md border border-transparent text-left font-sans leading-listing font-[510] tracking-normal transition-colors outline-none disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          poster &&
            "bg-image-scrim text-on-image hover:border-primary hover:bg-image-scrim hover:text-on-image aria-[current=page]:border-primary",
          frames[variant],
        )
      }
    >
      {poster && (
        <>
          <Artwork image={image} crop={crop} />
          <span
            aria-hidden
            className={cn(
              "absolute inset-0 -z-10",
              variant === "banner" &&
                "bg-linear-to-r/srgb from-image-scrim/95 via-image-scrim/60 via-[40%] to-image-scrim/15 to-[84%]",
              variant === "tile" &&
                "bg-linear-to-b/srgb from-transparent from-[25%] via-image-scrim/50 via-[65%] to-image-scrim/95",
              variant === "feature" && "bg-linear-20/srgb from-image-scrim via-image-scrim/65 via-[42%] to-transparent",
            )}
          />
        </>
      )}
      {row &&
        (image ? (
          <img src={image} alt="" className="size-9.25 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="grid size-9.25 shrink-0 place-items-center rounded-md bg-card text-primary [&>svg]:size-4.25">
            {icon}
          </span>
        ))}
      {thumb && (
        <span className="relative isolate grid h-11 w-10.5 shrink-0 place-items-center overflow-hidden rounded-md border border-on-image/10 bg-accent @[1121px]:size-13.75">
          {image ? <Artwork image={image} crop={crop} /> : icon}
        </span>
      )}
      <span
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          row && "gap-0.75",
          thumb && "gap-1 text-foreground",
          variant === "banner" && "gap-1.75",
        )}
      >
        {caption && (
          <span className="flex items-center gap-2.25 font-mono text-xs leading-caption font-[550] tracking-caption text-primary uppercase [&>svg]:size-4.5">
            {icon}
            {caption}
          </span>
        )}
        <strong className={cn("truncate", titles[variant])}>{title}</strong>
        {detail && (
          <span
            className={cn(
              "truncate",
              row && "text-muted-foreground",
              thumb && "text-xs leading-tight text-copy",
              variant === "banner" &&
                "flex items-center gap-1.75 text-xs leading-listing text-on-image/90 [&>svg]:size-3.5 [&>svg]:text-on-image/75",
            )}
          >
            {variant === "banner" && icon}
            {detail}
          </span>
        )}
        {meta && (
          <span className="flex items-center gap-1.25 truncate text-xs leading-tight text-muted-foreground [&>svg]:size-3.25">
            {meta}
          </span>
        )}
      </span>
      {variant !== "tile" && (
        <span
          className={cn(
            "flex shrink-0",
            row || variant === "feature" ? "[&>svg]:size-4.5" : "[&>svg]:size-4",
            current && "text-primary",
          )}
        >
          {trailing ?? (current ? <Check /> : <ChevronRight />)}
        </span>
      )}
    </BaseButton>
  )
}

/** Collection header with an independent create action and optional drill-in. */
export function IllustratedHeading({
  title,
  onOpen,
  create,
}: {
  title: string
  onOpen?: () => void
  create?: { label: string; onSelect: () => void; disabled?: boolean }
}) {
  return (
    <h2
      data-slot="illustrated-heading"
      className={cn(
        "flex shrink-0 items-center justify-between gap-2",
        onOpen ? "border-b border-border pb-2.25" : "mx-0.75 mb-px min-h-7 pl-1.75",
      )}
    >
      {onOpen ? (
        <BaseButton
          onClick={onOpen}
          className="flex items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring h-8.5 min-w-0 gap-2 border-0 px-0 font-heading text-collection leading-caption font-[645] tracking-collection text-foreground hover:bg-transparent hover:text-primary"
        >
          <span className="truncate">{title}</span>
          <ChevronRight className="size-4.5 text-chart-2" />
        </BaseButton>
      ) : (
        <span className="truncate font-mono text-caption leading-caption font-[550] tracking-caption text-muted-foreground uppercase">
          {title}
        </span>
      )}
      {create && (
        <Button
          variant={onOpen ? "outline" : "ghost"}
          size={onOpen ? "icon-tall" : "icon-sm"}
          title={create.label}
          aria-label={create.label}
          onClick={create.onSelect}
          disabled={create.disabled}
        >
          <Plus className={onOpen ? "size-4.5 text-chart-2" : "size-4"} />
        </Button>
      )}
    </h2>
  )
}
