/**
 * Cite previews by content type, from fixtures (synthetic content only): a rendered HTML page,
 * Markdown, code with its cited line, JSON, an image, a video, a sound and a web page, each drawn
 * through the real templates (web/src/cite/templates.tsx); a record's head with its address as a
 * link and its content tabs; and the media strip under a message.
 */
import {
  AudioLines,
  Braces,
  Copy,
  ExternalLink,
  Eye,
  FileCode,
  FileText,
  Globe,
  Image as ImageIcon,
  Package,
  Video,
} from "lucide-react"
import { useEffect } from "react"
import { CiteCard, type CiteFamily, CiteRecordHeader } from "@/components/ui/cite-card"
import { CiteMediaStrip } from "@/components/ui/cite-preview"
import { IconButton } from "@/components/ui/icon-button"
import type { RefEntity, RefIdentity } from "../cite/core/index.ts"
import { setLinkPreviewer } from "../cite/link-preview.ts"
import { CiteDetailSections, CiteSlotVisual, contentSlots } from "../cite/templates.tsx"
import { recapWav as audioURL, stagePng as imageURL, boardWebm as videoURL } from "./media-fixtures"
import { Section, Specimen } from "./Specimen"

const PAGE = `<!doctype html><html><head><style>
body{margin:0;font:14px/1.45 system-ui,sans-serif;color:#152d36;background:#f6f8f8}
header{padding:10px 22px;font-weight:700;font-size:13px;border-bottom:1px solid #dde5e7}
.hero{background:#11363e;color:#fff;padding:22px}.hero small{opacity:.7;letter-spacing:.08em;text-transform:uppercase;font-size:11px}
.hero h1{margin:6px 0 4px;font-size:22px}.m{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:16px 22px}
.m div{background:#fff;border:1px solid #dde5e7;border-radius:8px;padding:10px}.m b{display:block;font-size:22px;color:#086c74}
</style></head><body><header>Operations / Review</header>
<section class="hero"><small>Migration · Dec 26, 2026</small><h1>One engine per host</h1><p>Continue adoption while keeping the old path working.</p></section>
<section class="m"><div><b>4/12</b>Hosts moved</div><div><b>3/12</b>Proven</div><div><b>3/3</b>Patches</div><div><b>0/3</b>Accepted</div></section>
<script>document.body.innerHTML = "scripts must not run"</script>
</body></html>`

const MARKDOWN = `### Launch API

The narrow surface Ops uses to start and steer sessions on a host.

| Route | Does |
| --- | --- |
| \`GET /seats\` | seats with open sessions |
| \`POST /seats/{seat}/send\` | steer or queue a turn |`

const CODE = [
  "export function previewCode(p: RefPreview, max = 5): string {",
  "  const lines = p.lines ?? []",
  "  const start = p.start ?? 1",
  "  // Show from the cited lines when there are any",
  "  const from = p.markStart ? Math.max(0, p.markStart - start - 1) : 0",
  '  return lines.slice(from, from + max).join("\\n")',
  "}",
]

const JSON_TEXT = `{"id":"scout","name":"Scout","knowledge":["project/example","project/scout"],"tools":["search","notes","files","calendar"],"runtime":{"adapter":"claude","effort":"high"},"max_sessions":10,"strict_mcp":true}`

interface Fixture {
  id: string
  ref: RefIdentity
  entity?: RefEntity
  family: CiteFamily
  kindLabel: string
  icon: React.ReactNode
  shown?: string
}

const text = (lines: string[], start = 1, mark?: number): RefEntity["preview"] => ({
  kind: "text",
  lines,
  start,
  ...(mark ? { markStart: mark, markEnd: mark } : {}),
})

const FIXTURES: Fixture[] = [
  {
    id: "html",
    ref: { kind: "artifact", canonical: "artifact:project/ops/2026-12-26-migration-review/v2/index.html" },
    entity: {
      title: "One engine per host · Migration review",
      subtitle: "File in artifact “Migration review”, version 2",
      status: { label: "v2, latest", tone: "neutral" },
      fields: [
        { label: "By", value: "operations" },
        { label: "Size", value: "14 KB" },
      ],
      preview: text(PAGE.split("\n")),
    },
    shown: "https://artifacts.example.com/a/project/ops/2026-12-26-migration-review/v2/index.html",
    family: "ref",
    kindLabel: "Artifact",
    icon: <Package />,
  },
  {
    id: "markdown",
    ref: { kind: "path", canonical: "launcher/docs/launch-api.md" },
    entity: {
      title: "launch-api.md",
      subtitle: "example-org/launcher · docs",
      fields: [{ label: "Lines", value: "63" }],
      preview: text(MARKDOWN.split("\n")),
    },
    family: "file",
    kindLabel: "File",
    icon: <FileText />,
  },
  {
    id: "code",
    ref: { kind: "path", canonical: "web/src/cite/preview-code.ts:12" },
    entity: {
      title: "preview-code.ts",
      subtitle: "web/src/cite · line 12",
      fields: [{ label: "Lines", value: "25" }],
      preview: text(CODE, 10, 13),
    },
    family: "file",
    kindLabel: "File",
    icon: <FileCode />,
  },
  {
    id: "json",
    ref: { kind: "path", canonical: "config/agents/scout.json" },
    entity: {
      title: "agent.json",
      subtitle: "workstation · config/agents",
      fields: [{ label: "Size", value: "2.1 KB" }],
      preview: text([JSON_TEXT]),
    },
    family: "file",
    kindLabel: "File",
    icon: <Braces />,
  },
  {
    id: "image",
    ref: { kind: "path", canonical: "shots/stage-style.png" },
    entity: {
      title: "stage-style.png",
      subtitle: "File in Shots",
      preview: { kind: "image", image: imageURL, full: imageURL },
    },
    family: "file",
    kindLabel: "Image",
    icon: <ImageIcon />,
  },
  {
    id: "video",
    ref: { kind: "path", canonical: "demo/board-demo.webm" },
    entity: { title: "board-demo.webm", subtitle: "File in Demo", download: videoURL },
    family: "file",
    kindLabel: "Video",
    icon: <Video />,
  },
  {
    id: "audio",
    ref: { kind: "path", canonical: "audio/session-recap.wav" },
    entity: { title: "session-recap.wav", subtitle: "File in Audio", download: audioURL },
    family: "file",
    kindLabel: "Audio",
    icon: <AudioLines />,
  },
  {
    id: "web",
    ref: { kind: "url", canonical: "https://shiki.style/guide/transformers" },
    family: "ref",
    kindLabel: "Web page",
    icon: <Globe />,
  },
]

const footer = (url?: string) => (
  <>
    <IconButton variant="chrome-icon" size="icon-xs" label="View" icon={<Eye />} />
    <IconButton variant="chrome-icon" size="icon-xs" label="Open" icon={<ExternalLink />} />
    <IconButton variant="chrome-icon" size="icon-xs" label={url ? "Copy link" : "Copy reference"} icon={<Copy />} />
  </>
)

function PreviewCard({ f }: { f: Fixture }) {
  const slots = contentSlots(f.ref, f.entity)
  const url = f.shown ?? slots.url
  return (
    <div className="w-92 max-w-full rounded-lg bg-popover p-2.5 ring-1 ring-foreground/10">
      <CiteCard
        family={f.family}
        icon={f.icon}
        kindLabel={f.kindLabel}
        canonical={f.ref.canonical}
        title={f.entity?.title ?? f.ref.canonical.split("/").pop() ?? f.ref.canonical}
        subtitle={f.entity?.subtitle}
        status={f.entity?.status ? { label: f.entity.status.label, tone: "neutral" } : undefined}
        visual={<CiteSlotVisual visual={slots.visual} />}
        url={f.ref.kind === "url" ? undefined : url}
        fields={f.entity?.fields}
        actions={footer(url)}
      />
    </div>
  )
}

/** A web page's card is what an app's link previewer says; this fixture stands in for one. */
function useFixtureLinkPreviewer() {
  useEffect(
    () =>
      setLinkPreviewer(async (url) =>
        url.includes("shiki.style")
          ? {
              title: "Transformers | Shiki",
              site: "shiki.style",
              description: "Transformers customise the generated HTML: add classes, mark lines and words.",
              image: imageURL,
            }
          : null,
      ),
    [],
  )
}

export function CitePreviews() {
  useFixtureLinkPreviewer()
  const html = FIXTURES[0] as Fixture
  const htmlSlots = contentSlots(html.ref, html.entity, { ...html.entity, title: html.entity?.title ?? "", body: PAGE })
  return (
    <Section
      title="Cite previews by content type"
      about="Each reference shows what it is: a page rendered in a sandbox (its scripts do not run), Markdown rendered, code highlighted with the cited line marked, JSON pretty-printed, media inline. Fixtures only."
    >
      <Specimen id="cite/previews-by-type" label="hover cards, one per content type" wide>
        <div className="flex flex-wrap gap-3">
          {FIXTURES.map((f) => (
            <PreviewCard key={f.id} f={f} />
          ))}
        </div>
      </Specimen>
      <Specimen
        id="cite/record-content-tabs"
        label="a record's head with its address as a link, and its content tabs (Page · Source)"
        wide
      >
        <div className="flex max-w-2xl flex-col gap-3 rounded-lg bg-popover p-3 ring-1 ring-foreground/10">
          <CiteRecordHeader
            family="ref"
            icon={<Package />}
            kindLabel="Artifact"
            canonical={html.ref.canonical}
            title={html.entity?.title ?? ""}
            url={html.shown}
            status={{ label: "v2, latest" }}
            actions={
              <>
                <IconButton variant="chrome-icon" size="icon-xs" label="Open" icon={<ExternalLink />} />
                <IconButton variant="chrome-icon" size="icon-xs" label="Copy link" icon={<Copy />} />
              </>
            }
          />
          <CiteDetailSections tabs={htmlSlots.tabs}>{null}</CiteDetailSections>
        </div>
      </Specimen>
      <Specimen id="cite/media-strip" label="under a message: its images, video and sound">
        <CiteMediaStrip
          onOpen={() => {}}
          items={[
            { key: "img", type: "image", src: imageURL, label: "stage-style.png", icon: <ImageIcon /> },
            { key: "vid", type: "video", src: videoURL, label: "board-demo.webm", icon: <Video /> },
            { key: "aud", type: "audio", src: audioURL, label: "session-recap.wav", icon: <AudioLines /> },
          ]}
        />
      </Specimen>
    </Section>
  )
}
