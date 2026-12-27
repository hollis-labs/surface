/**
 * Cite Template Registry & Fixed-Slot Components (P8).
 *
 * Every Cite kind fills fixed slots so hover previews and detail headers share one consistent frame:
 * - lead: single-line context under the title
 * - visual: what the thing looks like: a rendered page, highlighted code, Markdown, JSON, an image,
 *   a video, a sound, a web page's card; or a meter, a live state
 * - facts: up to 3 in the hover preview; all in the detail summary strip
 * - excerpt: up to 3 lines in the hover preview; full body in the detail view
 * - sections: detail-only tabs (where lists render as structured rows and Raw is always last)
 * - tabs: detail tabs that show the content itself (Page · Source, Document · Source, Fields · JSON);
 *   when present they replace Overview and Raw
 *
 * Templates go by kind; references to a file or an address (path, artifact, url) also go by what
 * the file is (content.ts), so an HTML artifact shows the page, never its raw HTML.
 */
import { type ReactNode, useState } from "react"
import type { Components } from "react-markdown"
import { Badge } from "@/components/ui/badge"
import { CiteStatus } from "@/components/ui/cite-card"
import { CiteAudio, CiteImage, CitePageFrame, CiteVideo, CiteWebPreview } from "@/components/ui/cite-preview"
import { CodeLines } from "@/components/ui/code-lines"
import { Markdown } from "@/components/ui/markdown"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { prettyJSON } from "./content.ts"
import { ARTIFACT_KIND, FORGE_COMMIT_KIND, FORGE_PR_KIND, type RefEntity, type RefIdentity } from "./core/index.ts"
import { useHighlightedCode } from "./highlight.ts"
import { siteOf, useLinkPreview } from "./link-preview.ts"
import {
  type CiteDetailSection,
  type CiteSlotData,
  type CiteVisual,
  contentSlots,
  findField,
  PREVIEW_LINES,
  resolveAgainst,
} from "./slots.ts"
import type { CiteRecord } from "./store.ts"
import { fenced, fitsLayout, parseJSONDocument, toDocNode } from "./structured.ts"
import { DocValue } from "./structured-view.tsx"
import { getCiteTemplate, registerCiteTemplate } from "./template-registry.ts"

export {
  type CiteDetailSection,
  type CiteRowItem,
  type CiteSlotData,
  type CiteTemplate,
  type CiteVisual,
  contentSlots,
  contentURL,
  previewVisual,
} from "./slots.ts"
export { getCiteTemplate, registerCiteTemplate } from "./template-registry.ts"

function pathTemplate(ref: RefIdentity, entity: RefEntity | undefined, record?: CiteRecord | null): CiteSlotData {
  const isFolder = entity?.subtitle?.toLowerCase().startsWith("folder")
  if (isFolder)
    return { lead: entity?.subtitle, facts: entity?.fields, excerpt: entity?.description, content: "record" }
  const slots = contentSlots(ref, entity, record)
  return { ...slots, excerpt: slots.visual ? undefined : entity?.description }
}
registerCiteTemplate("path", pathTemplate)
registerCiteTemplate("path.relative", pathTemplate)
registerCiteTemplate(ARTIFACT_KIND, pathTemplate)
registerCiteTemplate("artifact.preview", (ref, entity, record) => ({
  ...contentSlots(ref, entity, record),
  excerpt: entity?.description,
}))
registerCiteTemplate("url", (ref, entity, record) => contentSlots(ref, entity, record))

// 5. Git Pull Request & Commit
registerCiteTemplate(FORGE_PR_KIND, (_ref, entity) => {
  const author = findField(entity, "Author")
  const branch = findField(entity, "Branch")
  return {
    lead: [author, branch].filter(Boolean).join(" · ") || entity?.subtitle,
    facts: entity?.fields,
    excerpt: entity?.description,
    url: entity?.url,
  }
})

registerCiteTemplate(FORGE_COMMIT_KIND, (_ref, entity) => {
  const author = findField(entity, "Author")
  const sha = findField(entity, "SHA")
  return {
    lead: [author, sha].filter(Boolean).join(" · ") || entity?.subtitle,
    facts: entity?.fields,
    excerpt: entity?.description,
    url: entity?.url,
  }
})

/** Resolve fixed-slot data for any reference, falling back to the default card mapping. */
export function resolveCiteSlots(
  ref: RefIdentity,
  entity: RefEntity | undefined,
  record?: CiteRecord | null,
): CiteSlotData {
  const tmpl = getCiteTemplate(ref.kind)
  if (tmpl) return tmpl(ref, entity, record)
  return {
    lead: record?.subtitle ?? entity?.subtitle,
    facts: record?.fields ?? entity?.fields,
    excerpt: record?.description ?? entity?.description,
    url: record?.url ?? entity?.url,
  }
}

/** Markdown components whose links resolve against `base` (a Markdown artifact's own address). */
function relativeLinks(base: string): Components {
  return {
    a: ({ node: _node, href, ...props }) => (
      <a
        href={resolveAgainst(href, base)}
        {...(href?.startsWith("#") ? {} : { target: "_blank", rel: "noreferrer noopener" })}
        {...props}
      />
    ),
  }
}

/** Highlighted code, numbered from `start` with the cited lines marked; text as it is without `start`. */
function CodeVisual({
  code,
  lang,
  start,
  mark,
  size,
}: {
  code: string
  lang?: string
  start?: number
  mark?: [number, number]
  size: "preview" | "full"
}) {
  const { lines } = useHighlightedCode(code, lang ?? "")
  const cited = mark ? (mark[0] === mark[1] ? `line ${mark[0]}` : `line ${mark[0]} to ${mark[1]}`) : undefined
  const block = (
    <CodeLines
      lines={lines}
      start={start ?? 1}
      mark={mark}
      lineNumbers={start !== undefined}
      maxLines={size === "preview" ? PREVIEW_LINES : undefined}
      label={`${lang ? `Code (${lang})` : "Code"}${cited ? `, cited ${cited}` : ""}`}
      className={size === "preview" ? "max-h-32 overflow-x-auto overflow-y-hidden" : "max-h-[60vh]"}
    />
  )
  if (size === "preview" || !cited) return block
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="type-meta text-muted-foreground">Cited: {cited}</p>
      {block}
    </div>
  )
}

/** A web page's card: the app previewer's title and image when it has them, the address otherwise. */
function WebVisual({ url }: { url: string }) {
  const p = useLinkPreview(url)
  const { host, path } = siteOf(url)
  return (
    <CiteWebPreview
      title={p?.title || host}
      site={p?.site || host}
      description={p?.description || (p?.title ? undefined : path || undefined)}
      image={p?.image}
    />
  )
}

/** Draws the single visual slot inside a CiteCard or CiteRecordHeader, or a detail tab's content at full size. */
export function CiteSlotVisual({
  visual,
  size = "preview",
}: {
  visual?: CiteVisual
  size?: "preview" | "full"
}): ReactNode {
  if (!visual) return null
  switch (visual.type) {
    case "meter": {
      const pct = visual.max > 0 ? Math.min(100, Math.max(0, Math.round((visual.value / visual.max) * 100))) : 0
      const barTone =
        visual.tone === "success"
          ? "bg-success"
          : visual.tone === "danger"
            ? "bg-destructive"
            : visual.tone === "warning"
              ? "bg-warning"
              : "bg-primary"
      return (
        <div className="flex flex-col gap-1 rounded-sm border border-border/70 bg-muted/30 px-2.5 py-1.5">
          <div className="flex items-center justify-between type-meta type-identifier">
            <span className="text-foreground/90">{visual.label}</span>
            <span className="text-muted-foreground">{pct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className={`h-full transition-all ${barTone}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      )
    }
    case "code":
      return visual.start === undefined && !visual.lang ? (
        <pre className="max-h-24 overflow-hidden rounded-sm border border-border/70 bg-muted/40 px-2.5 py-1.5 type-meta type-identifier text-foreground/90">
          <code>{visual.code}</code>
        </pre>
      ) : (
        <CodeVisual code={visual.code} lang={visual.lang} start={visual.start} mark={visual.mark} size={size} />
      )
    case "json": {
      const text = prettyJSON(visual.text) ?? visual.text
      return <CodeVisual code={text} lang="json" start={size === "full" ? 1 : undefined} size={size} />
    }
    case "markdown": {
      const components = visual.base ? relativeLinks(visual.base) : undefined
      return size === "preview" ? (
        <div className="max-h-36 overflow-hidden rounded-md bg-well px-2.5 py-2">
          <Markdown components={components}>{visual.text}</Markdown>
        </div>
      ) : (
        <Markdown size="document" components={components}>
          {visual.text}
        </Markdown>
      )
    }
    case "page":
      return <CitePageFrame src={visual.src} srcDoc={visual.srcDoc} title={visual.title} size={size} />
    case "image":
      return <CiteImage src={visual.src} alt={visual.alt} size={size} />
    case "video":
      return <CiteVideo src={visual.src} poster={visual.poster} title={visual.title} />
    case "audio":
      return <CiteAudio src={visual.src} title={visual.title} bars={size === "full" ? 80 : 48} />
    case "web":
      return <WebVisual url={visual.url} />
    case "state": {
      const dotTone =
        visual.tone === "success"
          ? "bg-success"
          : visual.tone === "danger"
            ? "bg-destructive"
            : visual.tone === "warning"
              ? "bg-warning"
              : "bg-primary"
      return (
        <div className="flex items-center justify-between gap-2 rounded-sm border border-border/70 bg-muted/30 px-2.5 py-1 type-meta type-identifier">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <span className={`size-2 rounded-full ${dotTone}`} />
            {visual.label}
          </span>
          {visual.detail && <span className="truncate text-muted-foreground">{visual.detail}</span>}
        </div>
      )
    }
    case "thumbnail":
      return (
        <div className="overflow-hidden rounded-sm border border-border/70 bg-muted/20">
          <img src={visual.src} alt={visual.alt ?? ""} className="max-h-32 w-full object-cover" />
        </div>
      )
  }
}

/** A JSON document's fields, laid out to be read; its text when it is too large to lay out. */
function JSONFields({ text }: { text: string }) {
  const doc = parseJSONDocument(text)
  if (!doc || !fitsLayout(text, doc)) return <CiteSlotVisual visual={{ type: "json", text }} size="full" />
  return <DocValue node={toDocNode(doc)} />
}

function SectionBody({ sec }: { sec: CiteDetailSection }) {
  if (sec.fields !== undefined) return <JSONFields text={sec.fields} />
  if (sec.visual) return <CiteSlotVisual visual={sec.visual} size="full" />
  if (sec.rows)
    return (
      <div className="flex flex-col divide-y divide-border/60 rounded-md border border-border/80 bg-card/40">
        {sec.rows.map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-2 px-3 py-2 type-meta">
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{row.label}</span>
            {row.meta && <span className="type-meta type-identifier text-muted-foreground">{row.meta}</span>}
            {row.status && <CiteStatus label={row.status.label} tone={row.status.tone} />}
          </div>
        ))}
      </div>
    )
  if (sec.markdown) return <Markdown>{sec.markdown}</Markdown>
  return null
}

/**
 * Detail sections tab view for CiteRecordView and CiteDrawer:
 * - Content tabs (`tabs`: Page · Source, Document · Source, Fields · JSON, Code, Image, Player) show
 *   the thing itself and replace Overview and Raw.
 * - Otherwise: Overview (the children), the sections, lists as structured rows, and Raw last.
 */
export function CiteDetailSections({
  sections,
  tabs,
  rawBody,
  children,
}: {
  sections?: CiteDetailSection[]
  tabs?: CiteDetailSection[]
  rawBody?: string
  children: ReactNode
}) {
  const content = tabs && tabs.length > 0 ? tabs : undefined
  const hasSections = Boolean(content) || (sections && sections.length > 0) || Boolean(rawBody)
  const [tab, setTab] = useState(content ? (content[0] as CiteDetailSection).id : "overview")
  const current = content && !content.some((t) => t.id === tab) ? (content[0] as CiteDetailSection).id : tab
  if (!hasSections) return <>{children}</>
  if (content && content.length === 1) return <SectionBody sec={content[0] as CiteDetailSection} />

  return (
    <Tabs value={current} onValueChange={(v) => setTab(String(v))} className="flex flex-col gap-3">
      <TabsList variant="line" className="w-full justify-start border-b border-border pb-1">
        {!content && <TabsTrigger value="overview">Overview</TabsTrigger>}
        {(content ?? sections ?? []).map((sec) => (
          <TabsTrigger key={sec.id} value={sec.id}>
            {sec.title}
            {sec.rows && (
              <Badge variant="secondary" size="xs" className="ml-1">
                {sec.rows.length}
              </Badge>
            )}
          </TabsTrigger>
        ))}
        {!content && rawBody && <TabsTrigger value="raw">Raw</TabsTrigger>}
      </TabsList>

      {!content && <TabsContent value="overview">{children}</TabsContent>}

      {(content ?? sections ?? []).map((sec) => (
        <TabsContent key={sec.id} value={sec.id}>
          <SectionBody sec={sec} />
        </TabsContent>
      ))}

      {!content && rawBody && (
        <TabsContent value="raw">
          <Markdown>{fenced(rawBody.trim(), rawBody.trim().startsWith("{") ? "json" : "markdown")}</Markdown>
        </TabsContent>
      )}
    </Tabs>
  )
}
