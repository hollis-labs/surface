import * as React from "react"
import { Badge, type BadgeAccent } from "@/components/ui/badge"
import { CiteFacts, CiteTile, CiteUrlLine } from "@/components/ui/cite-preview"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "cn"

/**
 * What a reference stands for, as a hover card (CiteCard) or the head of its record
 * (CiteRecordHeader). The card has three bands: the kind's tile, the title and where it is (the
 * reference as written) with its status; then what the thing looks like (`visual`: a page, code,
 * an image, a player), its address as a link and a few facts; then the actions (Open and Copy
 * link first). Every kind of reference is drawn with these; the caller maps its record onto the
 * props. `family` colours the tile where the palette states kind roles (cite-chip).
 */

type CiteFamily = "ref" | "task" | "forge" | "file" | "knowledge" | "agent"

type CiteTone = "neutral" | "info" | "success" | "warning" | "danger"

const badgeTone: Record<CiteTone, BadgeAccent | undefined> = {
  neutral: undefined,
  info: "primary",
  success: "success",
  warning: "warning",
  danger: "destructive",
}

/** A status as a badge in its tone. */
function CiteStatus({ label, tone = "neutral", className }: { label: string; tone?: CiteTone; className?: string }) {
  return (
    <Badge variant="outline" size="xs" data-slot="cite-status" tone={badgeTone[tone]} className={className}>
      {label}
    </Badge>
  )
}

interface CiteCardField {
  label: string
  value: string
  mono?: boolean
}

/** The kind, as the card's eyebrow: its icon, its name, and the status at the far end. */
function CiteKind({ icon, kindLabel, status }: { icon?: React.ReactNode; kindLabel: string; status?: { label: string; tone?: CiteTone } }) {
  return (
    <div className="flex items-center gap-1.5 type-meta type-identifier type-eyebrow text-muted-foreground [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-primary">
      {icon}
      <span className="min-w-0 flex-1 truncate">{kindLabel}</span>
      {status ? <CiteStatus label={status.label} tone={status.tone} /> : null}
    </div>
  )
}

function CiteCard({
  className,
  phase = "ready",
  icon,
  family,
  kindLabel,
  canonical,
  title,
  subtitle,
  visual,
  url,
  description,
  note,
  status,
  fields = [],
  updated,
  error,
  actions,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  /** loading draws a placeholder for what is still coming. */
  phase?: "loading" | "ready" | "not-found" | "error" | "unresolved"
  icon?: React.ReactNode
  /** The reference's kind family: the tile's colour where the palette states kind roles. */
  family?: CiteFamily
  kindLabel: string
  /** The reference as written: an id, a path, a URL. Shown under the title. */
  canonical: string
  title: string
  subtitle?: string
  /** What the thing looks like: a page, code, an image, a player (cite-preview, code-lines). */
  visual?: React.ReactNode
  /** Where it lives, drawn as a real link under the visual. */
  url?: string
  description?: string
  /** Why there is nothing more to show ("It may have been deleted…"). */
  note?: string
  status?: { label: string; tone?: CiteTone }
  fields?: CiteCardField[]
  /** When it last changed, already put in words ("updated 3m ago"). */
  updated?: string
  error?: string
  /** The actions at the foot: Open and Copy link first, then the rest (a menu). */
  actions?: React.ReactNode
}) {
  return (
    <div data-slot="cite-card" data-phase={phase} className={cn("flex min-w-0 flex-col gap-2 type-chrome", className)} {...props}>
      <div className="flex min-w-0 items-start gap-2.5">
        <CiteTile family={family} icon={icon} label={kindLabel} title={kindLabel} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {phase === "loading" && (!title || title === canonical) ? (
            <Skeleton data-slot="cite-card-title-skeleton" className="my-0.5 h-4 w-44" />
          ) : (
            <div className="line-clamp-2 type-chrome font-semibold break-words text-foreground">{title}</div>
          )}
          {subtitle ? (
            <div className="truncate type-meta text-muted-foreground">{subtitle}</div>
          ) : phase === "loading" ? (
            <Skeleton className="h-3 w-32" />
          ) : null}
          <code className="truncate type-meta type-identifier text-muted-foreground" title={canonical}>
            {canonical}
          </code>
        </div>
        {status ? <CiteStatus label={status.label} tone={status.tone} className="shrink-0" /> : null}
      </div>
      {phase === "loading" && !description ? (
        <div data-slot="cite-card-body-skeleton" className="flex flex-col gap-1.5 py-0.5">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-5/6" />
        </div>
      ) : null}
      {visual ? <div data-slot="cite-visual" className="min-w-0">{visual}</div> : null}
      {url ? <CiteUrlLine href={url} /> : null}
      {note ? <p className="line-clamp-4 type-meta text-muted-foreground">{note}</p> : null}
      {error ? <p className="type-meta text-destructive">{error}</p> : null}
      {description ? <p className="line-clamp-3 type-meta whitespace-pre-line text-foreground/85">{description}</p> : null}
      {fields.length > 0 ? (
        <CiteFacts facts={fields.slice(0, 3).map((f) => ({ label: f.label, value: f.value, mono: f.mono }))} />
      ) : phase === "loading" ? (
        <div data-slot="cite-card-fields-skeleton" className="flex gap-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-24" />
        </div>
      ) : null}
      {updated || actions ? (
        <div data-slot="cite-card-actions" className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
          {actions}
          <span className="ml-auto min-w-0 truncate type-meta type-identifier text-muted-foreground">{updated}</span>
        </div>
      ) : null}
    </div>
  )
}

/**
 * The head of a record read whole: compact single-bar eyebrow + actions, concise title,
 * and a tight inline metadata strip so the record's content gets maximum vertical room.
 */
function CiteRecordHeader({
  className,
  loading = false,
  icon,
  family,
  url,
  kindLabel,
  canonical,
  title,
  subtitle,
  visual,
  status,
  fields = [],
  updated,
  error,
  actions,
  renderValue,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  /** Renders skeleton placeholders for title, badge, and metadata strip without shifting header height. */
  loading?: boolean
  icon?: React.ReactNode
  /** The kind family: the eyebrow's colour where the palette states kind roles. */
  family?: CiteFamily
  /** Where it lives: a real link under the title. */
  url?: string
  kindLabel: string
  canonical: string
  title: string
  subtitle?: string
  visual?: React.ReactNode
  status?: { label: string; tone?: CiteTone }
  fields?: CiteCardField[]
  updated?: string
  error?: string
  actions?: React.ReactNode
  renderValue?: (field: CiteCardField) => React.ReactNode
}) {
  return (
    <div data-slot="cite-record-header" data-loading={loading ? "true" : undefined} className={cn("flex min-w-0 flex-col gap-1.5", className)} {...props}>
      <div className="flex min-h-6 flex-wrap items-center gap-1.5">
        <span
          data-cite-family={family}
          className="inline-flex items-center gap-1.5 type-meta type-identifier type-eyebrow text-muted-foreground [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-cite-icon"
        >
          {icon}
          <span className={family ? "text-cite-icon" : undefined}>{kindLabel}</span>
        </span>
        <span className="text-muted-foreground/40">·</span>
        <code className="max-w-72 truncate type-meta type-identifier text-muted-foreground" title={canonical}>
          {canonical}
        </code>
        {loading ? (
          <Skeleton data-slot="cite-header-badge-skeleton" className="h-4.5 w-16" />
        ) : status ? (
          <CiteStatus label={status.label} tone={status.tone} />
        ) : null}
        {!loading && updated ? <span className="type-meta type-identifier text-muted-foreground">{updated}</span> : null}
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-1">{actions}</div> : null}
      </div>
      <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {loading ? (
          <>
            <Skeleton data-slot="cite-header-title-skeleton" className="h-5 w-44" />
            <Skeleton className="h-3.5 w-24" />
          </>
        ) : (
          <>
            <h1 className="type-title break-words text-foreground">{title}</h1>
            {subtitle ? <span className="truncate type-meta text-muted-foreground">{subtitle}</span> : null}
          </>
        )}
      </div>
      {!loading && url ? <CiteUrlLine href={url} /> : null}
      {!loading && visual ? <div data-slot="cite-visual">{visual}</div> : null}
      {loading ? (
        <div data-slot="cite-header-meta-skeleton" className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-3.5 w-24" />
        </div>
      ) : fields.length > 0 ? (
        <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 type-meta">
          {fields.map((f) => (
            <span key={f.label} className="inline-flex min-w-0 max-w-full items-baseline gap-1">
              <span className="type-meta text-muted-foreground">{f.label}:</span>
              <span
                className={cn("min-w-0 truncate text-foreground/90", f.mono && "type-identifier")}
                title={f.value}
              >
                {renderValue ? renderValue(f) : f.value}
              </span>
            </span>
          ))}
        </div>
      ) : null}
      {error ? <p className="type-meta text-destructive">{error}</p> : null}
    </div>
  )
}

export { CiteCard, CiteKind, CiteRecordHeader, CiteStatus, type CiteCardField, type CiteFamily, type CiteTone }
