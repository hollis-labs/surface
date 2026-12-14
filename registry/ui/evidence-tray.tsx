import * as React from "react"
import { RefreshCwIcon, XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Item, ItemContent, ItemTitle } from "@/components/ui/item"
import { KeyValueStrip } from "@/components/ui/key-value-strip"
import { Label } from "@/components/ui/label"
import { MessageNotice } from "@/components/ui/message"
import { SectionLabel } from "@/components/ui/section-label"
import { Sidebar, SidebarBody, SidebarPeekHeader } from "@/components/ui/sidebar"
import { Textarea } from "@/components/ui/textarea"

/**
 * The staged-evidence tray: a panel that keeps the observations a person chose for a draft, beside
 * the rows they came from. It draws what it is given and calls back; the model that decides what
 * staging, refreshing and sending mean is the page SDK's (EvidencePanel, useEvidence), never here.
 *
 * A blocked entry (its source is revoked or missing) is drawn from its name and a reason alone:
 * the caller passes no fields, no label and no disclosures for it, and this draws none.
 */

export interface EvidenceField {
  id: string
  label: string
  /** A list is one line per item. */
  value: string | readonly string[]
}

export interface EvidenceTrayEntry {
  key: string
  name: string
  /** Set when the source cannot be read. Only the name and this are drawn. */
  blocked?: { access: "revoked" | "missing"; why: string }
  badge?: { label: string; tone: "neutral" | "warning" }
  /** One line saying which observation the draft carries and when it was observed. */
  summary?: string
  fields?: readonly EvidenceField[]
  /** What the recipient can see beyond the fields: kept apart from them, never merged. */
  disclosures?: readonly string[]
  /** A newer reading than the one the draft carries, and how it differs. */
  newer?: { heading: string; changes: readonly string[] }
  /** Shown with a newer reading, or after the draft was refreshed: which one the draft carries. */
  choice?: { usingOriginal: boolean; usingCurrent: boolean }
}

export interface EvidenceTrayProps extends Omit<React.ComponentProps<"aside">, "title" | "children"> {
  title?: string
  /** "2 staged", "Nothing staged yet". */
  meta: string
  /** One compact hint, shown while nothing is staged. */
  hint: string
  /** The live region's text: what the last change did. */
  status: string
  entries: readonly EvidenceTrayEntry[]
  /** Absent while nothing is staged: the wording and its actions are not drawn. */
  wording?: {
    value: string
    /** Quiet guidance, shown while there is no error. */
    note: string
    /** Validation, only when it is time to show it. */
    error?: string
    onChange: (value: string) => void
  }
  receipts?: readonly { id: number; label: string }[]
  /** Replaces the Review button's label. */
  reviewLabel?: string
  onRecheck: () => void
  onReview: () => void
  onRemove: (key: string) => void
  onKeepOriginal: (key: string) => void
  onUseCurrent: (key: string) => void
  onOpenReceipt: (id: number) => void
  /** Dialogs and other portalled children, drawn inside the panel's tree. */
  children?: React.ReactNode
}

function Fields({ fields }: { fields: readonly EvidenceField[] }) {
  if (!fields.length) return null
  return (
    <KeyValueStrip
      density="compact"
      items={fields.map((f) => ({
        id: f.id,
        label: f.label,
        value:
          typeof f.value === "string" ? (
            f.value
          ) : f.value.length ? (
            <ul className="list-disc pl-4">
              {f.value.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : (
            "none"
          ),
      }))}
    />
  )
}

/** What else the recipient can see: its own heading, apart from the fields the person chose. */
function Disclosures({ items }: { items: readonly string[] }) {
  if (!items.length) return null
  return (
    <div data-slot="evidence-disclosures" className="flex min-w-0 flex-col gap-0.5">
      <div className="type-label font-medium text-foreground">Also visible to the recipient</div>
      <ul className="list-disc pl-4 type-label text-muted-foreground">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  )
}

function EvidenceEntry({
  e,
  onRemove,
  onKeepOriginal,
  onUseCurrent,
}: {
  e: EvidenceTrayEntry
  onRemove: (key: string) => void
  onKeepOriginal: (key: string) => void
  onUseCurrent: (key: string) => void
}) {
  const header = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 truncate type-chrome font-medium">{e.name}</span>
      {e.blocked ? (
        <Badge tone="destructive">{e.blocked.access === "revoked" ? "Revoked" : "Missing"}</Badge>
      ) : (
        e.badge && <Badge tone={e.badge.tone}>{e.badge.label}</Badge>
      )}
      <Button size="icon-xs" variant="ghost" aria-label={`Remove ${e.name}`} title="Remove" onClick={() => onRemove(e.key)}>
        <XIcon />
      </Button>
    </div>
  )
  const frame =
    "flex min-w-0 flex-col gap-2 rounded-md border border-border p-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  if (e.blocked) {
    return (
      <li
        data-evidence-key={e.key}
        data-evidence-blocked={e.blocked.access}
        tabIndex={-1}
        aria-label={`${e.name}, ${e.blocked.access}. Contents hidden.`}
        className={frame}
      >
        {header}
        <MessageNotice tone="error">{e.blocked.why}</MessageNotice>
      </li>
    )
  }
  return (
    <li
      data-evidence-key={e.key}
      tabIndex={-1}
      aria-label={e.summary ? `${e.name}. ${e.summary}` : e.name}
      className={frame}
    >
      {header}
      {e.summary && <div className="type-label text-muted-foreground">{e.summary}</div>}
      <Fields fields={e.fields ?? []} />
      <Disclosures items={e.disclosures ?? []} />
      {e.newer && (
        <div className="flex min-w-0 flex-col gap-1.5 rounded-sm bg-muted/60 p-2">
          <div className="type-label font-medium">{e.newer.heading}</div>
          <ul className="list-disc pl-4 type-label text-muted-foreground">
            {e.newer.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {e.choice && (
        <div className="flex flex-wrap gap-2">
          <Button size="xs" variant="outline" aria-pressed={e.choice.usingOriginal} onClick={() => onKeepOriginal(e.key)}>
            Keep original
          </Button>
          <Button size="xs" variant="outline" aria-pressed={e.choice.usingCurrent} onClick={() => onUseCurrent(e.key)}>
            Use current
          </Button>
        </div>
      )}
    </li>
  )
}

function EvidenceTray({
  title = "Staged evidence",
  meta,
  hint,
  status,
  entries,
  wording,
  receipts = [],
  reviewLabel = "Review send (simulation)",
  onRecheck,
  onReview,
  onRemove,
  onKeepOriginal,
  onUseCurrent,
  onOpenReceipt,
  children,
  ...props
}: EvidenceTrayProps) {
  const errorId = React.useId()
  return (
    <Sidebar surface="peek" label={title} data-slot="evidence-tray" {...props}>
      <SidebarPeekHeader data-evidence="heading" tabIndex={-1} title={title} meta={meta} />
      <SidebarBody inset="peek">
        <div className="flex min-w-0 flex-col gap-3">
          <MessageNotice role="status" aria-live="polite" className="empty:hidden">
            {status}
          </MessageNotice>
          {entries.length === 0 ? (
            <MessageNotice>{hint}</MessageNotice>
          ) : (
            <ul className="flex flex-col gap-2">
              {entries.map((e) => (
                <EvidenceEntry key={e.key} e={e} onRemove={onRemove} onKeepOriginal={onKeepOriginal} onUseCurrent={onUseCurrent} />
              ))}
            </ul>
          )}
          {wording && entries.length > 0 && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${errorId}-wording`}>Wording</Label>
                <Textarea
                  id={`${errorId}-wording`}
                  data-evidence="wording"
                  value={wording.value}
                  rows={3}
                  placeholder="Say what you want reviewed."
                  aria-invalid={wording.error ? true : undefined}
                  aria-describedby={wording.error ? errorId : undefined}
                  onChange={(ev) => wording.onChange(ev.target.value)}
                />
                {wording.error ? (
                  <MessageNotice tone="error" role="alert" id={errorId}>
                    {wording.error}
                  </MessageNotice>
                ) : (
                  <MessageNotice>{wording.note}</MessageNotice>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={onRecheck}>
                  <RefreshCwIcon /> Recheck
                </Button>
                <Button size="sm" onClick={onReview}>
                  {reviewLabel}
                </Button>
              </div>
            </>
          )}
          {receipts.length > 0 && (
            <div className="flex flex-col gap-1">
              <SectionLabel trailing={`${receipts.length}`}>Receipts</SectionLabel>
              {receipts.map((r) => (
                <Item key={r.id} as="button" size="sm" onClick={() => onOpenReceipt(r.id)}>
                  <ItemContent>
                    <ItemTitle>{r.label}</ItemTitle>
                  </ItemContent>
                </Item>
              ))}
            </div>
          )}
        </div>
      </SidebarBody>
      {children}
    </Sidebar>
  )
}

export interface EvidenceReviewRow {
  key: string
  name: string
  /** Set when the source cannot be read: only the name and this are drawn. */
  blocked?: { access: "revoked" | "missing"; why: string }
  /** "Restart pending · observed 14:30 UTC". */
  summary?: string
  fields?: readonly EvidenceField[]
  disclosures?: readonly string[]
  /** One line, for a reading newer than the one this row carries. */
  note?: string
}

export interface EvidenceReviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  /** The wording, as it would be sent or was sent. */
  text: string
  rows: readonly EvidenceReviewRow[]
  /** A message that must be read before acting, announced as an alert. */
  alert?: string
  footnote: string
  /** The dialog's actions. */
  actions?: React.ReactNode
}

function EvidenceReviewDialog({
  open,
  onOpenChange,
  title,
  description,
  text,
  rows,
  alert,
  footnote,
  actions,
}: EvidenceReviewDialogProps) {
  // A failed submission disables the focused action. Keep keyboard users in the dialog,
  // at the reason they could not proceed, without moving focus again on unrelated renders.
  const notice = React.useRef<HTMLParagraphElement>(null)
  const blocked = open && !!alert
  React.useEffect(() => {
    if (blocked) notice.current?.focus()
  }, [blocked])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-2.5 wrap-anywhere">
          {alert && (
            <MessageNotice ref={notice} tabIndex={-1} tone="error" role="alert">
              {alert}
            </MessageNotice>
          )}
          <p className="whitespace-pre-wrap type-body">{text}</p>
          <ul className="flex flex-col gap-2">
            {rows.map((r) => (
              <li key={r.key} className="flex flex-col gap-1 rounded-md border border-border p-2">
                <div className="type-chrome font-medium">{r.name}</div>
                {r.blocked ? (
                  <MessageNotice tone="error">{r.blocked.why}</MessageNotice>
                ) : (
                  <>
                    {r.summary && <div className="type-label text-muted-foreground">{r.summary}</div>}
                    <Fields fields={r.fields ?? []} />
                    <Disclosures items={r.disclosures ?? []} />
                    {r.note && <MessageNotice>{r.note}</MessageNotice>}
                  </>
                )}
              </li>
            ))}
          </ul>
          <MessageNotice>{footnote}</MessageNotice>
        </div>
        {actions && <DialogFooter>{actions}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}

export { EvidenceTray, EvidenceReviewDialog }
