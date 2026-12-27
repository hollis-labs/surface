import * as React from "react"
import { cn } from "cn"

/**
 * What a reference looks like, by content type: the parts a Cite card, a record and a chat
 * message's media strip are drawn with. A rendered page (sandboxed: no scripts, no access to the
 * app), an image, a video or an audio file that plays inline, a web page's card, the address as a
 * real link, and a row of facts. They draw what they are given; finding it is the caller's.
 *
 * `family` is the reference's kind family (cite-chip): the tile and media captions take its colour
 * where the palette states kind roles, and stay neutral elsewhere.
 */

type CiteFamily = "ref" | "task" | "forge" | "file" | "knowledge" | "agent"

/** The kind's icon on a small tinted square: the card's and the record's mark. */
function CiteTile({
  family,
  icon,
  label,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & { family?: CiteFamily; icon?: React.ReactNode; label?: string }) {
  return (
    <span
      data-slot="cite-tile"
      data-cite-family={family}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-md border border-cite-edge bg-cite-tint-strong text-cite-icon [&>svg]:size-4",
        className,
      )}
      {...props}
    >
      {icon}
    </span>
  )
}

/**
 * A page drawn as itself, in a sandbox with no scripts, no forms and no access to this app (an
 * empty `sandbox`). `size="preview"` is a half-scale thumbnail that takes no pointer or focus (the
 * card is the target); `size="full"` is the page at full scale, scrolled inside its frame.
 */
function CitePageFrame({
  src,
  srcDoc,
  title,
  size = "preview",
  className,
}: {
  src?: string
  srcDoc?: string
  title: string
  size?: "preview" | "full"
  className?: string
}) {
  const preview = size === "preview"
  return (
    <div
      data-slot="cite-page-frame"
      data-size={size}
      className={cn(
        "relative w-full overflow-hidden rounded-md border border-border bg-card",
        preview ? "h-36" : "h-[min(60vh,28rem)]",
        className,
      )}
    >
      <iframe
        title={title}
        sandbox=""
        referrerPolicy="no-referrer"
        loading="lazy"
        src={srcDoc === undefined ? src : undefined}
        srcDoc={srcDoc}
        tabIndex={preview ? -1 : undefined}
        aria-hidden={preview ? true : undefined}
        className={cn(
          "absolute top-0 left-0 border-0",
          preview ? "pointer-events-none h-[200%] w-[200%] origin-top-left scale-50" : "size-full",
        )}
      />
    </div>
  )
}

/** An image, contained in its frame. */
function CiteImage({
  src,
  alt,
  size = "preview",
  className,
}: {
  src: string
  alt: string
  size?: "preview" | "full"
  className?: string
}) {
  return (
    <div
      data-slot="cite-image"
      className={cn("overflow-hidden rounded-md border border-border bg-well leading-none", className)}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={cn("block w-full object-contain", size === "preview" ? "max-h-40" : "max-h-[70vh]")}
      />
    </div>
  )
}

/** A video that plays inline: its poster (or first frame) and its length, with the player's own controls. */
function CiteVideo({ src, poster, title, className }: { src: string; poster?: string; title: string; className?: string }) {
  return (
    <div data-slot="cite-video" className={cn("overflow-hidden rounded-md border border-border bg-well", className)}>
      {/* biome-ignore lint/a11y/useMediaCaption: the owner's own recordings carry no caption track */}
      <video
        src={src}
        poster={poster}
        controls
        playsInline
        preload="metadata"
        aria-label={title}
        className="block max-h-56 w-full"
      />
    </div>
  )
}

/** A deterministic bar pattern for a sound, from its address: decoration, not a measurement. */
function bars(seed: string, n: number): number[] {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    const r = ((h >>> 0) % 1000) / 1000
    out.push(0.25 + 0.75 * Math.abs(Math.sin(i * 0.7 + r) * Math.cos(i * 0.23)))
  }
  return out
}

/** An audio file: a waveform for its shape and the player's own controls (time and length). */
function CiteAudio({
  src,
  title,
  bars: count = 48,
  className,
}: {
  src: string
  title: string
  bars?: number
  className?: string
}) {
  const heights = React.useMemo(() => bars(src, count), [src, count])
  return (
    <div
      data-slot="cite-audio"
      data-cite-family="file"
      className={cn("flex flex-col gap-2 rounded-md bg-well p-2.5", className)}
    >
      <div aria-hidden="true" className="flex h-9 items-center gap-0.5">
        {heights.map((h, i) => (
          <i
            // biome-ignore lint/suspicious/noArrayIndexKey: bars have no identity but their place
            key={i}
            className="block flex-1 rounded-xs bg-cite-icon opacity-55"
            style={{ height: `${Math.round(h * 100)}%` }}
          />
        ))}
      </div>
      {/* biome-ignore lint/a11y/useMediaCaption: the owner's own recordings carry no caption track */}
      <audio src={src} controls preload="metadata" aria-label={title} className="h-8 w-full" />
    </div>
  )
}

/** A web page as a card: its image when the site has one, its title, its site and a line about it. */
function CiteWebPreview({
  title,
  site,
  description,
  image,
  className,
}: {
  title: string
  site: string
  description?: string
  image?: string
  className?: string
}) {
  return (
    <div data-slot="cite-web-preview" className={cn("grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5", className)}>
      {image ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-15 w-22 rounded-md border border-border object-cover"
        />
      ) : null}
      <div className={cn("flex min-w-0 flex-col gap-0.5", !image && "col-span-2")}>
        <span className="truncate type-chrome font-medium text-foreground">{title}</span>
        <span className="truncate type-meta type-identifier text-muted-foreground">{site}</span>
        {description ? <span className="line-clamp-2 type-meta text-foreground/85">{description}</span> : null}
      </div>
    </div>
  )
}

/** The reference's address, as a real link (it opens in a new tab), in the link colour. */
function CiteUrlLine({ href, label, className }: { href: string; label?: string; className?: string }) {
  return (
    <a
      data-slot="cite-url-line"
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      title={href}
      className={cn(
        "block min-w-0 truncate type-meta type-identifier text-link underline decoration-link/40 underline-offset-2 outline-none hover:decoration-link focus-visible:decoration-link focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
    >
      {label ?? href.replace(/^https?:\/\//, "")}
    </a>
  )
}

/** A row of short facts ("By operations · Files 1 · 14 KB"); a value is drawn in the identifier face. */
function CiteFacts({
  facts,
  className,
}: {
  facts: readonly { label: string; value?: string; mono?: boolean }[]
  className?: string
}) {
  if (!facts.length) return null
  return (
    <div data-slot="cite-facts" className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5 type-meta text-muted-foreground", className)}>
      {facts.map((f, i) => (
        <React.Fragment key={`${f.label}:${f.value ?? ""}`}>
          {i > 0 ? <span aria-hidden="true">·</span> : null}
          <span className="min-w-0 truncate">
            {f.label}
            {f.value ? (
              <>
                {" "}
                <span className={cn("text-foreground", f.mono !== false && "type-identifier")}>{f.value}</span>
              </>
            ) : null}
          </span>
        </React.Fragment>
      ))}
    </div>
  )
}

/** "0:42", "1:03:07": a length in seconds as a player says it. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}

/** A video's thumbnail: its poster (or first frame), a play mark and its length, read from the file. */
function VideoThumb({ src, poster, duration }: { src: string; poster?: string; duration?: string }) {
  const [length, setLength] = React.useState<string | undefined>(duration)
  return (
    <>
      <video
        src={src}
        poster={poster}
        preload="metadata"
        muted
        playsInline
        tabIndex={-1}
        aria-hidden="true"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget
          if (duration) return
          if (Number.isFinite(v.duration) && v.duration > 0) setLength(clock(v.duration))
          // A recorder's file often has no length in its header: seeking past the end makes the
          // browser find it (durationchange), then the frame goes back to the start.
          else v.currentTime = 1e7
        }}
        onDurationChange={(e) => {
          const v = e.currentTarget
          if (duration || !Number.isFinite(v.duration) || v.duration <= 0 || length) return
          setLength(clock(v.duration))
          v.currentTime = 0
        }}
        className="pointer-events-none size-full object-cover"
      />
      <span className="absolute top-1/2 left-1/2 grid size-8 -translate-1/2 place-items-center rounded-full bg-image-scrim/60 text-on-image">
        <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true">
          <path d="M7 4l13 8-13 8z" fill="currentColor" />
        </svg>
      </span>
      {length ? (
        <span
          data-slot="cite-media-duration"
          className="absolute right-1.5 bottom-1.5 rounded-xs bg-image-scrim/70 px-1 type-meta type-identifier text-on-image"
        >
          {length}
        </span>
      ) : null}
    </>
  )
}

interface CiteMediaItem {
  key: string
  type: "image" | "video" | "audio"
  src: string
  poster?: string
  label: string
  icon?: React.ReactNode
  /** Its length in words ("0:42"), when known. */
  duration?: string
}

/** Under a message: a thumbnail for each image, video and sound it refers to. Each opens its record. */
function CiteMediaStrip({
  items,
  onOpen,
  className,
}: {
  items: readonly CiteMediaItem[]
  onOpen: (item: CiteMediaItem) => void
  className?: string
}) {
  if (!items.length) return null
  return (
    <div data-slot="cite-media-strip" className={cn("my-1 flex flex-wrap gap-2", className)}>
      {items.map((m) => (
        <button
          key={m.key}
          type="button"
          data-cite-family="file"
          aria-label={`${m.type === "image" ? "Image" : m.type === "video" ? "Video" : "Audio"}: ${m.label}`}
          onClick={() => onOpen(m)}
          className="group/thumb relative flex w-39 flex-col overflow-hidden rounded-lg border border-border bg-card text-left outline-none hover:border-cite-edge-strong focus-visible:border-cite-edge-strong focus-visible:ring-1 focus-visible:ring-ring max-sm:w-[calc(50%-0.25rem)]"
        >
          <span className="relative block h-22 w-full overflow-hidden bg-well">
            {m.type === "image" ? (
              <img src={m.src} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
            ) : m.type === "video" ? (
              <VideoThumb src={m.src} poster={m.poster} duration={m.duration} />
            ) : (
              <span aria-hidden="true" className="flex size-full items-center gap-0.5 px-1.5">
                {bars(m.src, 36).map((h, i) => (
                  <i
                    // biome-ignore lint/suspicious/noArrayIndexKey: bars have no identity but their place
                    key={i}
                    className="block flex-1 rounded-xs bg-cite-icon opacity-60"
                    style={{ height: `${Math.round(h * 70)}%` }}
                  />
                ))}
              </span>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 px-2 py-1 type-meta type-identifier text-cite-icon [&>svg]:size-3 [&>svg]:shrink-0">
            {m.icon}
            <span className="min-w-0 truncate">{m.label}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export {
  CiteAudio,
  CiteFacts,
  CiteImage,
  type CiteMediaItem,
  CiteMediaStrip,
  CitePageFrame,
  CiteTile,
  CiteUrlLine,
  CiteVideo,
  CiteWebPreview,
}
