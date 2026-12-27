/**
 * Cite in the page: a reference as a chip with a hover card (CiteRef), plain text with its
 * references as chips (CiteText), and what Markdown needs to do the same (citeMarkdownExtensions).
 */
import {
  Bot,
  Boxes,
  Brain,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Folder,
  GitCommitHorizontal,
  GitPullRequest,
  Layers,
  Link2,
  ListChecks,
  type LucideIcon,
  Mail,
  NotebookText,
  Package,
  Radar,
  Radio,
  RefreshCw,
  Target,
  Zap,
} from "lucide-react"
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { CiteCard, type CiteTone } from "@/components/ui/cite-card"
import { CiteChip, type CiteChipState } from "@/components/ui/cite-chip"
import { CodeTokens } from "@/components/ui/code-lines"
import { CodeOutput } from "@/components/ui/code-output"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { IconButton } from "@/components/ui/icon-button"
import { ObjectActionsMenu } from "../desk/ObjectActionsMenu"
import { CiteActionSlot } from "./action-slot.tsx"
import { codeCandidateChip, codeCandidateView } from "./code-candidate.ts"
import { CITE_COPY_ATTR, CITE_HREF_ATTR, citeCopyText, installCiteCopy } from "./copy.ts"
import {
  buildPreviewCard,
  FORGE_COMMIT_KIND,
  FORGE_PR_KIND,
  familyOf,
  forgeUrlFor,
  type RefEntity,
  type RefIdentity,
  type RefState,
  unavailableTitle,
} from "./core/index.ts"
import { fenceOf, useHasCodeHighlighter, useHighlightedCode } from "./highlight.ts"
import { CITE_ATTR, CITE_ELEMENT, citeSegmentLabel, createRemarkCite } from "./remark.ts"
import { isFileContent } from "./slots.ts"
import {
  canResolve,
  citeTextSegments,
  kindLabel,
  machines,
  openCiteDrawer,
  openReference,
  openURL,
  refreshRef,
  registry,
  requestRef,
  useCiteConfigVersion,
  useRefState,
} from "./store.ts"
import { CiteSlotVisual, resolveCiteSlots } from "./templates.tsx"

// Kinds contribute icon tokens; the page only maps tokens to glyphs.
const ICONS: Record<string, LucideIcon> = {
  task: ListChecks,
  epic: Layers,
  project: Layers,
  sprint: Layers,
  plan: Layers,
  memory: Brain,
  agent: Bot,
  message: Mail,
  document: NotebookText,
  target: Target,
  registry: Boxes,
  radar: Radar,
  compass: Layers,
  folder: Folder,
  "list-todo": ListChecks,
  gauge: Radar,
  "git-pull-request": GitPullRequest,
  "git-commit-horizontal": GitCommitHorizontal,
  file: FileText,
  link: Link2,
  fragment: Zap,
  package: Package,
  radio: Radio,
}
export const iconFor = (kind: string): LucideIcon => ICONS[registry.get(kind)?.icon ?? ""] ?? Link2

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** "3m ago", from an ISO time. */
export function ago(iso?: string): string | undefined {
  if (!iso) return undefined
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms)) return undefined
  const m = Math.round(ms / 60000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

/** "updated 3m ago", as the card's foot says it. */
export const updatedAgo = (iso?: string) => {
  const a = ago(iso)
  return a ? `updated ${a}` : undefined
}

/**
 * What the actions menu needs to act on the file itself: where its original bytes are, and its
 * Files place and path when Files reads it (for Download and Publish to artifacts).
 */
export function fileIdentity(e?: RefEntity): { download?: string; place?: string; path?: string } {
  if (!e || e.unavailable) return {}
  const out: { download?: string; place?: string; path?: string } = {}
  if (e.download) out.download = e.download
  if (e.open?.command === "files.open") {
    const place = e.open.args?.place
    const path = e.open.args?.path
    if (typeof place === "string" && typeof path === "string" && path) Object.assign(out, { place, path })
  }
  return out
}

/** "updated 3m ago · read 20s ago": when the thing changed, and when what is shown was read. */
export const freshness = (updated?: string, readAt?: string) =>
  [updatedAgo(updated), readAt ? `read ${ago(readAt)}` : undefined].filter(Boolean).join(" · ") || undefined

/** A subtitle worth showing: not the kind's own name again ("Torque task" under "TORQUE TASK"). */
export const subtitleFor = (kind: string, subtitle?: string) =>
  subtitle && subtitle.trim().toLowerCase() !== kindLabel(kind).toLowerCase() ? subtitle : undefined

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** What the card says when there is nothing to show (Basalisk's wording). */
const NOTES: Partial<Record<string, string>> = {
  "not-found": "It may have been deleted, or it may not be readable.",
  unresolved: "No preview for this kind yet.",
}

/** What the chip says about a reference that cannot be shown, for its accessible name. */
const UNAVAILABLE_WORDS: Record<string, string> = {
  unsupported: "no preview for this form",
  outside: "outside what this app may read",
  refused: "not shown, looks like a credential",
  unreadable: "could not be read",
  unreachable: "could not be reached",
}

/** The registry card's phase for a Cite phase: an unreachable holder looks like a failed lookup. */
export const cardPhase = (card: { phase: string; unavailable?: { reason: string } }) =>
  card.phase === "unavailable"
    ? card.unavailable?.reason === "unreachable"
      ? ("error" as const)
      : ("unresolved" as const)
    : (card.phase as "loading" | "ready" | "not-found" | "error" | "unresolved")

/** The reference as text to paste back into a message: its prefixed form where the kind has one. */
export function referenceText(refId: RefIdentity, raw?: string): string {
  if (raw) return raw
  switch (refId.kind) {
    case "registry.record":
      return `registry:${refId.canonical}`
    case "ops.workstream":
      return `ops:${refId.canonical}`
    case "align.proposal":
      return `align:${refId.canonical}`
    case "align.droppad":
      return `droppad:${refId.canonical}`
    case "tracker.list":
      return `tracker:${refId.canonical}`
    case "tracker.item":
      return `tracker.item:${refId.canonical}`
    case "tesseract.item":
      return `tesseract:${refId.canonical}`
    default:
      return refId.canonical
  }
}

/**
 * A card's or record's actions: icons whose names show in a tooltip on hover and on keyboard focus.
 * A focused icon's tooltip would take the first Escape for itself (it closes and stops the key);
 * here Escape goes to what holds the actions instead, as it did when they were words: the hover
 * card closes back to its chip, the record's drawer closes.
 */
export function CiteActions({ onEscape, children }: { onEscape?: () => void; children: ReactNode }) {
  return (
    <div
      className="contents"
      onKeyDownCapture={(e) => {
        if (!onEscape || e.key !== "Escape" || e.nativeEvent.isComposing) return
        // Only the actions themselves: a menu one of them opened is elsewhere in the page.
        if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
        e.preventDefault()
        e.stopPropagation()
        onEscape()
      }}
    >
      {children}
    </div>
  )
}

/**
 * A button that copies text and says so for a moment: an icon, its name in the tooltip and to a
 * screen reader; when copied the icon becomes a check, the name "Copied", and a polite status says it.
 */
export function CopyAction({ text, label, className }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <>
      <IconButton
        variant="chrome-icon"
        size="icon-xs"
        className={className}
        data-slot="cite-copy"
        label={done ? "Copied" : label}
        icon={done ? <Check className="text-success" /> : <Copy />}
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(
            () => {
              setDone(true)
              window.clearTimeout(timer.current)
              timer.current = window.setTimeout(() => setDone(false), 1400)
            },
            () => {},
          )
        }}
      />
      <span role="status" aria-live="polite" className="sr-only">
        {done ? "Copied" : ""}
      </span>
    </>
  )
}

/** The hover card's body for a reference: what it is, as far as is known now. */
export function RefCard({
  refId,
  raw,
  href,
  onCloseHover,
  opener,
}: {
  refId: RefIdentity
  raw?: string
  /** The address the reference was written as, if it was a link (it keeps its fragment). */
  href?: string
  onCloseHover?: () => void
  /** The chip the card belongs to: focus goes back to it when the record opened from here closes. */
  opener?: () => HTMLElement | null
}) {
  const state = useRefState(refId.kind, refId.canonical, canResolve(refId.kind))
  const card = buildPreviewCard(registry, refId, state)
  const Icon =
    refId.kind === "path" && state.status === "found" && state.entity.subtitle?.startsWith("Folder")
      ? Folder
      : iconFor(refId.kind)
  const entity = state.status === "found" ? state.entity : undefined
  const slots = resolveCiteSlots(refId, entity)
  const isURL = refId.kind === "url"
  const isForge = refId.kind === FORGE_PR_KIND || refId.kind === FORGE_COMMIT_KIND
  const externalUrl = isURL
    ? (href ?? refId.canonical)
    : (slots.url ?? entity?.url ?? (isForge ? forgeUrlFor(refId.kind, refId.canonical) : undefined))
  const family = familyOf(refId.kind, registry.get(refId.kind))
  const title =
    card.phase === "not-found"
      ? "Not found"
      : card.phase === "error"
        ? "Could not be looked up"
        : card.phase === "unavailable"
          ? unavailableTitle(card.unavailable?.reason)
          : isURL
            ? hostOf(refId.canonical)
            : card.title
  const viewInDrawer = () => {
    onCloseHover?.()
    // The card is in a portal: the record opens in the chip's window, as a click on the chip does.
    const chip = opener?.() ?? null
    const winId = chip?.closest?.("[data-window]")?.getAttribute("data-window") ?? undefined
    openCiteDrawer(refId, winId, chip)
  }
  const open = () => {
    onCloseHover?.()
    openReference(refId, entity, externalUrl)
  }
  // A web page opens where it lives; everything else is viewed here first.
  const direct = isURL
  return (
    <CiteCard
      phase={cardPhase(card)}
      icon={<Icon />}
      family={family}
      kindLabel={kindLabel(refId.kind)}
      canonical={refId.canonical}
      title={title}
      subtitle={
        isURL ? undefined : card.phase === "ready" ? subtitleFor(refId.kind, slots.lead ?? card.subtitle) : undefined
      }
      visual={card.phase === "ready" || isURL ? <CiteSlotVisual visual={slots.visual} /> : undefined}
      url={externalUrl && !isURL ? externalUrl : undefined}
      note={isURL ? undefined : card.phase === "unavailable" ? card.unavailable?.message : NOTES[card.phase]}
      description={isFileContent(slots) ? slots.excerpt : (slots.excerpt ?? card.description)}
      status={card.status ? { label: card.status.label, tone: card.status.tone as CiteTone } : undefined}
      fields={slots.facts ?? card.fields}
      updated={freshness(card.updatedAt, entity?.preview?.readAt)}
      error={card.phase === "error" ? card.error : undefined}
      actions={
        <CiteActions
          onEscape={
            onCloseHover
              ? () => {
                  onCloseHover()
                  opener?.()?.focus()
                }
              : undefined
          }
        >
          {!direct && (
            <IconButton
              variant="chrome-icon"
              size="icon-xs"
              data-slot="cite-view"
              label="View"
              icon={<Eye />}
              onClick={viewInDrawer}
            />
          )}
          <IconButton
            variant="chrome-icon"
            size="icon-xs"
            data-slot="cite-open"
            label={isForge && externalUrl && hostOf(externalUrl).endsWith("github.com") ? "Open on GitHub" : "Open"}
            icon={<ExternalLink />}
            onClick={open}
          />
          <CopyAction
            text={externalUrl ?? referenceText(refId, raw)}
            label={externalUrl ? "Copy link" : "Copy reference"}
          />
          <CiteActionSlot
            ref={refId}
            entity={entity}
            url={externalUrl}
            text={referenceText(refId, raw)}
            place="card"
            close={() => onCloseHover?.()}
          />
          <span className="ml-auto flex items-center gap-0.5">
            {canResolve(refId.kind) && (
              <IconButton
                variant="chrome-icon"
                size="icon-xs"
                data-slot="cite-preview-refresh"
                disabled={state.status === "loading"}
                label="Refresh preview"
                icon={
                  <RefreshCw
                    className={state.status === "loading" ? "animate-spin motion-reduce:animate-none" : undefined}
                  />
                }
                onClick={() => refreshRef(refId)}
              />
            )}
            <ObjectActionsMenu
              obj={{
                kind: refId.kind,
                id: refId.canonical,
                title: card.title,
                subtitle: (slots.excerpt ?? card.description) || (slots.lead ?? card.subtitle),
                url: externalUrl,
                ...fileIdentity(entity),
              }}
              onAction={() => onCloseHover?.()}
            />
          </span>
        </CiteActions>
      }
    />
  )
}

const chipState = (s: RefState): CiteChipState =>
  s.status === "unavailable"
    ? s.reason === "unreachable"
      ? "error"
      : "unsupported"
    : s.status === "found" ||
        s.status === "not-found" ||
        s.status === "error" ||
        s.status === "loading" ||
        s.status === "unsupported"
      ? s.status
      : "idle"

/** The state said in words, for the chip's accessible name; nothing when there is nothing to say. */
const STATE_WORDS: Partial<Record<CiteChipState, string>> = {
  loading: "looking it up",
  "not-found": "not found",
  error: "could not be looked up",
  unsupported: "no preview available",
}

/**
 * A reference, inline: an icon and a label, with a card on hover or focus, opened in the Cite
 * Object Drawer on click. The inline chip keeps its written label and font metrics stable so
 * async preview resolution never shifts surrounding text or the hover card position.
 */
export function CiteRef({
  refId,
  raw,
  label,
  mono,
  href,
  asWritten,
}: {
  refId: RefIdentity
  raw?: string
  label?: string
  mono?: boolean
  /** The address of the link the reference was written as, if it was one. */
  href?: string
  /** The chip says exactly what was written, unshortened (an owner's own message). */
  asWritten?: boolean
}) {
  const [hoverOpen, setHoverOpen] = useState(false)
  const chipRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(installCiteCopy, [])
  const resolvable = canResolve(refId.kind)
  const state = useRefState(refId.kind, refId.canonical, resolvable)
  const Icon = iconFor(refId.kind)
  const kind = registry.get(refId.kind)
  const written = label ?? kind?.chipLabel?.(refId, raw ?? refId.canonical) ?? raw ?? refId.canonical
  // Only replace the inline text if nothing readable was written; keeping `written` prevents
  // layout shift in the source text and hover card when the first fetch resolves.
  const text =
    written || (state.status === "found" && state.entity.chipLabel ? state.entity.chipLabel : refId.canonical)
  const shown = resolvable ? chipState(state) : "unsupported"
  const words =
    refId.kind === "url"
      ? undefined
      : state.status === "unavailable"
        ? (UNAVAILABLE_WORDS[state.reason] ?? "not shown")
        : STATE_WORDS[shown]
  // What a copy of the surrounding text puts in the chip's place: the reference as written.
  const copy = citeCopyText(raw ?? text, label, href)
  return (
    <HoverCard
      open={hoverOpen}
      onOpenChange={(open) => {
        setHoverOpen(open)
        if (open && resolvable) requestRef(refId)
      }}
    >
      <HoverCardTrigger
        delay={240}
        closeDelay={120}
        render={
          <CiteChip
            icon={<Icon aria-hidden="true" />}
            label={asWritten ? text : clip(text, 56)}
            state={shown}
            mono={Boolean(mono)}
            family={familyOf(refId.kind, kind)}
            data-kind={refId.kind}
            {...{ [CITE_COPY_ATTR]: copy, [CITE_HREF_ATTR]: href }}
            aria-label={`${kindLabel(refId.kind)}: ${text}${words ? ` (${words})` : ""}`}
            draggable
            ref={chipRef}
            aria-keyshortcuts="ArrowDown"
            onKeyDown={(e) => {
              // The card opens on focus; ArrowDown moves into it, so its actions are reachable by keyboard.
              if (e.key !== "ArrowDown") return
              e.preventDefault()
              setHoverOpen(true)
              if (resolvable) requestRef(refId)
              window.requestAnimationFrame(() =>
                cardRef.current?.querySelector<HTMLElement>("button:not([disabled]), a[href]")?.focus(),
              )
            }}
            onDragStart={(e) => {
              e.stopPropagation()
              const rawToken = referenceText(refId, raw)
              e.dataTransfer.effectAllowed = "copyMove"
              e.dataTransfer.setData(
                "application/x-surface-cite",
                JSON.stringify({
                  kind: refId.kind,
                  canonical: refId.canonical,
                  raw: rawToken,
                  label: text,
                }),
              )
              e.dataTransfer.setData("text/plain", rawToken)
            }}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setHoverOpen(false)
              // A web address opens where it lives; its card is on hover and focus.
              if (refId.kind === "url") {
                openURL(href ?? refId.canonical)
                return
              }
              if (refId.kind === FORGE_PR_KIND || refId.kind === FORGE_COMMIT_KIND) {
                const url =
                  (state.status === "found" ? state.entity.url : undefined) ?? forgeUrlFor(refId.kind, refId.canonical)
                if (url) {
                  openURL(url)
                  return
                }
              }
              const winId =
                (e.currentTarget as HTMLElement | null)?.closest?.("[data-window]")?.getAttribute("data-window") ??
                undefined
              openCiteDrawer(refId, winId, chipRef.current)
            }}
          />
        }
      />
      <HoverCardContent className="w-92" align="start">
        {/* Escape inside the card returns focus to its chip. */}
        <div
          ref={cardRef}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return
            e.stopPropagation()
            setHoverOpen(false)
            chipRef.current?.focus()
          }}
        >
          <RefCard
            refId={refId}
            raw={raw}
            href={href}
            onCloseHover={() => setHoverOpen(false)}
            opener={() => chipRef.current}
          />
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}

/** Plain text with its references as chips. For text that is not Markdown. */
export function CiteText({
  text,
  asWritten,
  plain,
}: {
  text: string
  /** Each chip says exactly what was written, so the text reads as typed (an owner's own message). */
  asWritten?: boolean
  /** Keys (composer-core.ts) of references to keep as plain text: the owner undid their chips. */
  plain?: ReadonlySet<string>
}) {
  const seen = new Map<string, number>()
  return (
    <>
      {citeTextSegments(text).map((s) => {
        if (s.type === "text") return s.text
        const id = `${s.kind}\u0000${s.raw}`
        const n = seen.get(id) ?? 0
        seen.set(id, n + 1)
        if (plain?.has(`${id}\u0000${n}`)) return s.raw
        // As a rendered message: a bare ULID only once it resolves, its text as written until then.
        if (s.verify)
          return (
            <CiteIfFound key={`${s.start}:${s.kind}`} refId={{ kind: s.kind, canonical: s.canonical }} code={s.raw} />
          )
        return (
          <CiteRef
            key={`${s.start}:${s.kind}`}
            refId={{ kind: s.kind, canonical: s.canonical, meta: s.meta }}
            raw={s.raw}
            label={citeSegmentLabel(s, asWritten)}
            mono={s.mono}
            asWritten={asWritten}
          />
        )
      })}
    </>
  )
}

/** The remark plugin over the page's registry. */
export const remarkCite = createRemarkCite(registry, { machines })

/** A cite element's meta: an object of strings and numbers, or nothing. */
function parseMeta(json?: string): Record<string, string | number> | undefined {
  if (!json) return undefined
  try {
    const v: unknown = JSON.parse(json)
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined
    const out: Record<string, string | number> = {}
    for (const [k, x] of Object.entries(v)) if (typeof x === "string" || typeof x === "number") out[k] = x
    return out
  } catch {
    return undefined
  }
}

/** An id in code that is a chip only once it resolves to a record; the code it was written as until then. */
function CiteIfFound({ refId, code }: { refId: RefIdentity; code: ReactNode }) {
  const resolvable = canResolve(refId.kind)
  const state = useRefState(refId.kind, refId.canonical, resolvable)
  if (codeCandidateView(resolvable, state) === "code") return <>{code}</>
  return <CiteRef refId={refId} {...codeCandidateChip(refId.canonical)} mono />
}

/** The `cite` element remarkCite makes, drawn as a chip; any other <cite> as it is. */
function CiteElement({
  node: _node,
  children,
  ...props
}: ComponentProps<"cite"> & { node?: unknown; children?: ReactNode }) {
  const p = props as Record<string, string | undefined>
  const kind = p[CITE_ATTR.kind]
  const id = p[CITE_ATTR.id]
  if (!kind || !id) return <cite {...props}>{children}</cite>
  if (p[CITE_ATTR.verify] === "found") return <CiteIfFound refId={{ kind, canonical: id }} code={children} />
  const raw = typeof children === "string" ? children : Array.isArray(children) ? children.join("") : id
  const meta = parseMeta(p[CITE_ATTR.meta])
  return (
    <CiteRef
      refId={meta ? { kind, canonical: id, meta } : { kind, canonical: id }}
      raw={raw}
      label={p[CITE_ATTR.label]}
      mono={p[CITE_ATTR.mono] === "true"}
      href={p[CITE_ATTR.href]}
    />
  )
}

/** A fenced code block's tokens from the app's highlighter, in the block's own frame. */
function HighlightedFence({ lang, code, ...props }: ComponentProps<"pre"> & { lang: string; code: string }) {
  const { lines } = useHighlightedCode(code, lang)
  return (
    <CodeOutput {...props} fullText={code}>
      <code className={lang ? `language-${lang}` : undefined}>
        <CodeTokens lines={lines} />
      </code>
    </CodeOutput>
  )
}

/**
 * A Markdown code block: highlight.js in the page (the Markdown default) until the app installs a
 * highlighter (setCodeHighlighter), then that highlighter's tokens.
 */
function CitePre({ node, children, ...props }: ComponentProps<"pre"> & { node?: unknown }) {
  const remote = useHasCodeHighlighter()
  const fence = remote ? fenceOf(node) : undefined
  return (
    <div data-slot="markdown-code" className="my-2 first:mt-0 last:mb-0">
      {fence ? (
        <HighlightedFence {...props} lang={fence.lang} code={fence.code} />
      ) : (
        <CodeOutput {...props}>{children}</CodeOutput>
      )}
    </div>
  )
}

/**
 * What Markdown needs to show references as chips: the remark plugin and the component that
 * draws its element (and code blocks through the app's highlighter, when it has one). For the
 * Markdown component's `remarkPlugins` and `components`, or its MarkdownExtensions provider
 * (every Markdown below it).
 */
export const citeMarkdownExtensions = {
  remarkPlugins: [remarkCite],
  components: { [CITE_ELEMENT]: CiteElement, pre: CitePre },
}

/**
 * citeMarkdownExtensions, new only when the Cite config file changes (repositories, machines,
 * the artifacts service), so text already drawn is read again with the new values then, and
 * never otherwise.
 */
export function useCiteMarkdownExtensions(): typeof citeMarkdownExtensions {
  const v = useCiteConfigVersion()
  return useMemo(
    () =>
      v === 0
        ? citeMarkdownExtensions
        : { remarkPlugins: [createRemarkCite(registry, { machines })], components: citeMarkdownExtensions.components },
    [v],
  )
}
