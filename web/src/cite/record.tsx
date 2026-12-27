/**
 *The record view (surface.cite) and the slide-over Cite Object Drawer (<CiteDrawer />):
 * a cited record read whole, with a compact header and reusable <ObjectActionsMenu />.
 */
import { Braces, ExternalLink, ListTree, RefreshCw, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { CiteRecordHeader, type CiteTone } from "@/components/ui/cite-card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Markdown } from "@/components/ui/markdown"
import { OverlayPanel, OverlayPanelContent, OverlayPanelTitle } from "@/components/ui/overlay-panel"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ObjectActionsMenu } from "../desk/ObjectActionsMenu"
import type { ViewProps } from "../sdk/types"
import { CiteActionSlot } from "./action-slot.tsx"
import { buildPreviewCard, familyOf, unavailableTitle } from "./core/index.ts"
import { isFileContent } from "./slots.ts"
import {
  type CiteDrawerEntry,
  type CiteRecord,
  canResolve,
  closeCiteDrawer,
  getCachedRecord,
  kindLabel,
  loadRecord,
  openReference,
  refreshRef,
  registry,
  useCiteDrawer,
  useRefState,
} from "./store.ts"
import { fenced, fitsLayout, parseJSONDocument, splitFrontMatter, toDocNode } from "./structured.ts"
import { DocFields, DocValue } from "./structured-view.tsx"
import { CiteDetailSections, CiteSlotVisual, resolveCiteSlots } from "./templates.tsx"
import {
  CiteText,
  CopyAction,
  fileIdentity,
  freshness,
  iconFor,
  referenceText,
  subtitleFor,
  updatedAgo,
} from "./ui.tsx"

/**
 * A record's text: Markdown (its front matter, if any, as fields above it), or, when it is a
 * JSON document (a collab/v1 one has front matter over it), its fields laid out to be read,
 * with the JSON a toggle away, shown as it was written. A document too large to lay out is
 * shown as its text.
 */
export function RecordBody({ body }: { body: string }) {
  const front = useMemo(() => (parseJSONDocument(body) ? undefined : splitFrontMatter(body)), [body])
  const json = front ? front.rest : body
  const doc = useMemo(() => parseJSONDocument(json), [json])
  const fits = useMemo(() => (doc ? fitsLayout(json, doc) : false), [json, doc])
  const node = useMemo(() => (doc && fits ? toDocNode(doc) : undefined), [doc, fits])
  const [mode, setMode] = useState<"fields" | "raw">("fields")
  const head = front?.fields.length ? <DocFields fields={front.fields} /> : null
  if (doc && !fits)
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {head}
        <p className="type-meta text-muted-foreground">
          This JSON document is too large to lay out; it is shown as it is.
        </p>
        <pre className="font-mono type-meta break-all whitespace-pre-wrap">{json}</pre>
      </div>
    )
  if (!node)
    return front ? (
      <div className="flex min-w-0 flex-col gap-4">
        {head}
        <Markdown>{front.rest}</Markdown>
      </div>
    ) : (
      <Markdown>{body}</Markdown>
    )
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {head}
      <ToggleGroup
        variant="outline"
        size="sm"
        spacing={0}
        value={[mode]}
        onValueChange={(v: string[]) => v[0] && setMode(v[0] as "fields" | "raw")}
        aria-label="How the document is shown"
      >
        <ToggleGroupItem value="fields" aria-label="As fields">
          <ListTree />
          Fields
        </ToggleGroupItem>
        <ToggleGroupItem value="raw" aria-label="As raw JSON">
          <Braces />
          JSON
        </ToggleGroupItem>
      </ToggleGroup>
      {mode === "fields" ? <DocValue node={node} /> : <Markdown>{fenced(json.trim(), "json")}</Markdown>}
    </div>
  )
}

function CiteBodySkeleton() {
  return (
    <div data-slot="cite-body-skeleton" className="flex flex-col gap-3">
      <div data-slot="cite-tabs-skeleton" className="flex items-center gap-6 border-b border-border pb-2">
        <Skeleton className="h-3.5 w-16" />
        <Skeleton className="h-3.5 w-10" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
      <Skeleton className="h-24 w-full" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-5/6" />
        <Skeleton className="h-3.5 w-1/2" />
      </div>
    </div>
  )
}

function deduplicateSubtitle(subtitle: string | undefined, statusLabel: string | undefined): string | undefined {
  if (!subtitle) return undefined
  if (!statusLabel) return subtitle
  const parts = subtitle
    .split("·")
    .map((p) => p.trim())
    .filter((p) => p && p.toLowerCase() !== statusLabel.trim().toLowerCase())
  return parts.length > 0 ? parts.join(" · ") : undefined
}

export function CiteRecordView({ win, desk }: ViewProps) {
  const kind = String(win.args?.kind ?? "")
  const id = String(win.args?.id ?? "")
  const [rec, setRec] = useState<CiteRecord | null>(() =>
    kind && id ? (getCachedRecord({ kind, canonical: id }) ?? null) : null,
  )
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const load = useCallback(
    (forceRefresh = false) => {
      if (!kind || !id) return
      if (!forceRefresh) {
        const cached = getCachedRecord({ kind, canonical: id })
        if (cached) {
          setRec(cached)
          setError("")
          setBusy(false)
          void desk.setTitle(win.id, cached.chipLabel || cached.title)
          return
        }
      }
      setBusy(true)
      setError("")
      loadRecord({ kind, canonical: id }, { forceRefresh })
        .then((r) => {
          setRec(r)
          void desk.setTitle(win.id, r.chipLabel || r.title)
        })
        .catch((err: Error) => setError(err.message))
        .finally(() => setBusy(false))
    },
    [kind, id, desk, win.id],
  )
  useEffect(() => {
    setRec(kind && id ? (getCachedRecord({ kind, canonical: id }) ?? null) : null)
    load(false)
  }, [kind, id, load])
  useEffect(() => desk.report(win.id, { kind: "record", ref: `cite:${kind}:${id}` }), [desk, win.id, kind, id])

  const Icon = iconFor(kind)
  if (!rec && error)
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyTitle>{kindLabel(kind)}</EmptyTitle>
          <EmptyDescription>{error}</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" size="sm" onClick={() => load(true)}>
          <RefreshCw />
          Try again
        </Button>
      </Empty>
    )
  if (!rec)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="border-b border-border bg-card/40 px-3.5 py-2.5">
          <CiteRecordHeader
            loading
            icon={<Icon />}
            kindLabel={kindLabel(kind)}
            canonical={id}
            title={id}
            actions={
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => load(true)}
                disabled={busy}
                title="Refresh record"
                aria-label="Refresh record"
              >
                <RefreshCw className={busy ? "size-3.5 animate-spin motion-reduce:animate-none" : "size-3.5"} />
              </Button>
            }
          />
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3.5">
          <CiteBodySkeleton />
        </div>
      </div>
    )
  const slots = resolveCiteSlots({ kind, canonical: id }, rec, rec)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-border bg-card/40 px-3.5 py-2.5">
        <CiteRecordHeader
          icon={<Icon />}
          family={familyOf(kind, registry.get(kind))}
          url={slots.url ?? rec.url}
          kindLabel={kindLabel(kind)}
          canonical={id}
          title={rec.title}
          subtitle={
            rec.unavailable ? unavailableTitle(rec.unavailable.reason) : subtitleFor(kind, slots.lead ?? rec.subtitle)
          }
          visual={slots.tabs ? undefined : <CiteSlotVisual visual={slots.visual} />}
          status={rec.status ? { label: rec.status.label, tone: rec.status.tone as CiteTone } : undefined}
          fields={slots.facts ?? rec.fields}
          renderValue={(f) => (f.mono ? <CiteText text={f.value} /> : f.value)}
          updated={updatedAgo(rec.updatedAt)}
          error={error || undefined}
          actions={
            <>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => load(true)}
                disabled={busy}
                title="Refresh record"
                aria-label="Refresh record"
              >
                <RefreshCw className={busy ? "size-3.5 animate-spin motion-reduce:animate-none" : "size-3.5"} />
                Reload
              </Button>
              {(slots.url ?? rec.url) ? (
                <Button
                  variant="default"
                  size="xs"
                  onClick={() => openReference({ kind, canonical: id }, rec, slots.url ?? rec.url)}
                >
                  <ExternalLink className="size-3.5" />
                  Open
                </Button>
              ) : null}
              <CopyAction
                text={slots.url ?? rec.url ?? referenceText({ kind, canonical: id })}
                label={(slots.url ?? rec.url) ? "Copy link" : "Copy reference"}
              />
              <CiteActionSlot
                ref={{ kind, canonical: id }}
                entity={rec}
                url={slots.url ?? rec.url}
                text={referenceText({ kind, canonical: id })}
                place="record"
                close={() => {}}
              />
              <ObjectActionsMenu
                obj={{
                  kind,
                  id,
                  title: rec.title,
                  subtitle: rec.description || rec.subtitle,
                  url: rec.url,
                  body: rec.body,
                  ...fileIdentity(rec),
                }}
              />
            </>
          }
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        <CiteDetailSections sections={slots.sections} tabs={slots.tabs} rawBody={rec.body}>
          {rec.body ? (
            <RecordBody body={rec.body} />
          ) : (
            <p className="text-muted-foreground">
              {(isFileContent(slots) ? undefined : rec.description) ||
                rec.unavailable?.message ||
                "Nothing more to show."}
            </p>
          )}
        </CiteDetailSections>
      </div>
    </div>
  )
}

export function CiteDrawerBody({ active, onClose }: { active: CiteDrawerEntry; onClose?: () => void }) {
  const kind = active.kind
  const id = active.canonical
  const resolvable = Boolean(kind && canResolve(kind))
  const refState = useRefState(kind, id, resolvable)
  const preview = useMemo(() => buildPreviewCard(registry, active, refState), [active, refState])
  const [rec, setRec] = useState<CiteRecord | null>(() =>
    kind && id ? (getCachedRecord({ kind, canonical: id }) ?? null) : null,
  )
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    (forceRefresh = false) => {
      if (!kind || !id || !resolvable) {
        setRec(null)
        setError("")
        setBusy(false)
        return
      }
      if (!forceRefresh) {
        const cached = getCachedRecord({ kind, canonical: id })
        if (cached) {
          setRec(cached)
          setError("")
          setBusy(false)
          return
        }
      }
      setBusy(true)
      setError("")
      loadRecord({ kind, canonical: id }, { forceRefresh })
        .then((r) => setRec(r))
        .catch((err: Error) => {
          setRec(null)
          setError(err.message)
        })
        .finally(() => setBusy(false))
    },
    [kind, id, resolvable],
  )

  useEffect(() => {
    const cached = kind && id ? (getCachedRecord({ kind, canonical: id }) ?? null) : null
    setRec(cached)
    setError("")
    if (!cached) load(false)
    else setBusy(false)
  }, [kind, id, load])

  const Icon = iconFor(kind)
  const entity = refState.status === "found" ? refState.entity : undefined
  // Known by name, not shown (outside the places, refused, unreachable): say which and why.
  const why = rec?.unavailable ?? (refState.status === "unavailable" ? preview.unavailable : undefined)
  const slots = useMemo(() => resolveCiteSlots(active, rec ?? entity, rec ?? undefined), [active, rec, entity])
  const title = rec?.title ?? preview?.title ?? id
  const status = rec?.status ?? preview?.status
  const rawSubtitle = why
    ? unavailableTitle(why.reason)
    : subtitleFor(kind, slots.lead ?? rec?.subtitle ?? preview?.subtitle)
  const subtitle = deduplicateSubtitle(rawSubtitle, status?.label)
  const fields = slots.facts ?? rec?.fields ?? preview?.fields ?? []
  const updated = freshness(rec?.updatedAt ?? preview?.updatedAt, rec?.preview?.readAt ?? entity?.preview?.readAt)
  const description = isFileContent(slots) ? why?.message : (rec?.description ?? preview?.description ?? why?.message)
  const url = slots.url ?? rec?.url ?? entity?.url ?? (kind === "url" ? id : undefined)
  const loading = Boolean(resolvable && busy && !rec)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div data-slot="cite-drawer-header" className="relative border-b border-border bg-card/50 py-2.5 pr-11 pl-3.5">
        <CiteRecordHeader
          loading={loading}
          icon={<Icon />}
          family={familyOf(kind, registry.get(kind))}
          url={url}
          kindLabel={kindLabel(kind)}
          canonical={id}
          title={title}
          subtitle={subtitle}
          status={status ? { label: status.label, tone: status.tone as CiteTone } : undefined}
          fields={fields}
          renderValue={(f) => (f.mono ? <CiteText text={f.value} /> : f.value)}
          updated={updated}
          error={!rec && !entity && error ? error : undefined}
          actions={
            <>
              {resolvable && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  data-slot="cite-refresh"
                  onClick={() => {
                    refreshRef(active)
                    load(true)
                  }}
                  disabled={busy}
                  title="Refresh"
                  aria-label="Refresh reference"
                >
                  <RefreshCw className={busy ? "size-3.5 animate-spin motion-reduce:animate-none" : "size-3.5"} />
                </Button>
              )}
              <Button
                variant="default"
                size="xs"
                data-slot="cite-drawer-open"
                onClick={() => openReference(active, rec ?? entity, url)}
                title={url ? `Open ${url}` : "Open"}
              >
                <ExternalLink className="size-3.5" />
                Open
              </Button>
              <CopyAction text={url ?? referenceText(active)} label={url ? "Copy link" : "Copy reference"} />
              <CiteActionSlot
                ref={{ kind, canonical: id, meta: active.meta }}
                entity={rec ?? entity}
                url={url}
                text={referenceText(active)}
                place="record"
                close={() => {}}
              />
              <ObjectActionsMenu
                obj={{
                  kind,
                  id,
                  title,
                  subtitle: description || subtitle,
                  url,
                  body: rec?.body || description,
                  ...fileIdentity(rec ?? entity),
                }}
              />
            </>
          }
        />
        {onClose && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="absolute top-2.5 right-2.5 size-6 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close reference drawer"
          >
            <X className="size-3.5" />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        {loading ? (
          <CiteBodySkeleton />
        ) : (
          <div className="flex flex-col gap-3">
            {slots.visual && !slots.tabs ? <CiteSlotVisual visual={slots.visual} /> : null}
            <CiteDetailSections sections={slots.sections} tabs={slots.tabs} rawBody={rec?.body}>
              {rec?.body ? (
                <RecordBody body={rec.body} />
              ) : description ? (
                <div className="flex flex-col gap-3">
                  <Markdown>{description}</Markdown>
                </div>
              ) : (
                <p className="text-muted-foreground type-meta">
                  {kind === "url"
                    ? "External web address. Use Source or the actions menu above to share, bookmark, or add to context."
                    : "No additional body content for this reference."}
                </p>
              )}
            </CiteDetailSections>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Window-scoped floating OverlayPanel for a cited reference (docs/taste.md §6).
 * Renders inside a module window's OverlayRegion / WindowScope so the rest of the desk stays usable.
 */
export function WindowCiteDrawer({ windowId }: { windowId: string }) {
  const active = useCiteDrawer()
  const isForThisWindow = Boolean(active && active.windowId === windowId)

  if (!isForThisWindow || !active) return null

  return (
    <OverlayPanel open={isForThisWindow} onOpenChange={(open) => !open && closeCiteDrawer()} scope="window">
      <OverlayPanelContent
        data-slot="window-cite-drawer"
        width="md"
        side="right"
        fullHeight
        showCloseButton={false}
        aria-label={`Reference ${active.kind}:${active.canonical}`}
      >
        <OverlayPanelTitle className="sr-only">{`${kindLabel(active.kind)}: ${active.canonical}`}</OverlayPanelTitle>
        <CiteDrawerBody active={active} onClose={closeCiteDrawer} />
      </OverlayPanelContent>
    </OverlayPanel>
  )
}

/**
 * Desk-scoped floating OverlayPanel fallback when a Cite chip is clicked outside a module window
 * (e.g. in the global Agent panel or top bar).
 */
export function CiteDrawer() {
  const active = useCiteDrawer()
  const isGlobal = Boolean(active && !active.windowId)
  const kind = active?.kind ?? ""
  const id = active?.canonical ?? ""

  return (
    <OverlayPanel open={isGlobal} onOpenChange={(open) => !open && closeCiteDrawer()} scope="desk">
      <OverlayPanelContent
        width="lg"
        side="right"
        fullHeight
        showCloseButton={false}
        aria-label={`${kindLabel(kind)}: ${id}`}
      >
        <OverlayPanelTitle className="sr-only">{`${kindLabel(kind)}: ${id}`}</OverlayPanelTitle>
        {isGlobal && active && <CiteDrawerBody active={active} onClose={closeCiteDrawer} />}
      </OverlayPanelContent>
    </OverlayPanel>
  )
}
