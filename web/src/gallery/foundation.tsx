/**
 * Theme: the Foundation preview (Study 15, draft, opt-in). A Notes reading passage and a handoff card,
 * composed only from installed registry components, drawn in the draft Mint and Signal looks (each
 * with its own dark and light mode) beside the shipped graphite palette for comparison.
 *
 * All content here is simulated for review. Nothing in this file is read by the app: the draft
 * palettes come from `@hollis-labs/surface-theme` (never in the picker), and the draft roles in
 * `registry/theme/surface.css` apply only under `data-foundation`, which only this preview sets.
 */
import {
  applyPalette,
  FOUNDATION_PALETTES,
  type FoundationLook,
  foundationPalette,
  type Palette,
  SURFACE_DARK,
  SURFACE_LIGHT,
  type TypeStyle,
} from "@hollis-labs/surface-theme"
import { ArrowLeftRightIcon, GitPullRequestIcon, NotebookPenIcon, SaveIcon } from "lucide-react"
import { createContext, type ReactNode, useContext, useId, useLayoutEffect, useRef, useState } from "react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { CiteChip } from "@/components/ui/cite-chip"
import { Identifier } from "@/components/ui/identifier"
import { Label } from "@/components/ui/label"
import { Markdown } from "@/components/ui/markdown"
import { MetaLine } from "@/components/ui/meta-line"
import { RecordHeaderEyebrow, RecordHeaderFacts, RecordHeaderTitle } from "@/components/ui/record-header"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { HandoffExample } from "./handoff"
import { PermissionExample } from "./permission"
import { PlainQuestion, RequestExample } from "./request"
import { Specimen } from "./Specimen"
import { ThemeChoice } from "./theme"

const BoundaryElement = createContext<HTMLElement | null>(null)

export type FoundationChoice = FoundationLook | "graphite"
export type FoundationMode = "dark" | "light"
export type FoundationDensity = "compact" | "regular" | "roomy"

/** The palette a look and mode draw: a Foundation draft, or the shipped graphite one for comparison. */
export function foundationChoicePalette(look: FoundationChoice, mode: FoundationMode): Palette {
  if (look === "graphite") return mode === "dark" ? SURFACE_DARK : SURFACE_LIGHT
  return foundationPalette(look, mode)
}

/**
 * The preview boundary: draws its children in one palette, chosen here and nowhere else. A Foundation
 * look also opts into the draft roles (`data-foundation`) and a density; graphite sets neither, so it
 * renders exactly as the shipped theme does. Dark and light are stated explicitly by the palette.
 */
export function FoundationBoundary({
  look,
  mode,
  density = "regular",
  type = "mixed",
  className,
  children,
}: {
  look: FoundationChoice
  mode: FoundationMode
  density?: FoundationDensity
  type?: TypeStyle
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [element, setElement] = useState<HTMLElement | null>(null)
  const palette = foundationChoicePalette(look, mode)
  useLayoutEffect(() => {
    if (!ref.current) return
    setElement(ref.current)
    return applyPalette(palette, ref.current, type)
  }, [palette, type])
  const draft = look !== "graphite"
  return (
    <BoundaryElement.Provider value={element}>
      <div
        ref={ref}
        data-foundation={draft ? look : undefined}
        data-density={draft ? density : undefined}
        data-foundation-preview={`${look}-${mode}`}
        className={`bg-desk text-foreground type-body ${className ?? ""}`}
      >
        {children}
      </div>
    </BoundaryElement.Provider>
  )
}

const NOTE = `A citation is a promise that the reader can get back to the source. The preview should make that promise easy to keep, and it should read like [the rest of the note](https://example.com/cite-previews), with this one colour reserved for references.

## Interaction

> When the original control has closed, return focus to the next meaningful place in the conversation.`

const EDIT =
  "A preview should keep you in the conversation. Focus a citation to see its source, then press Escape to return to the exact place you were reading."

/** A Notes reading passage: record header, document-size Markdown, an editable paragraph, a task, references. */
function NotesPassage({ gap, inset }: { gap: string; inset: string }) {
  const id = useId()
  return (
    <article
      aria-label="Notes: Inline Cite previews"
      className={`flex min-w-0 flex-1 flex-col rounded-lg bg-background ${inset} ${gap}`}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <RecordHeaderEyebrow>
              <NotebookPenIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
              <span className="min-w-0 type-eyebrow">Interaction design</span>
            </RecordHeaderEyebrow>
            <RecordHeaderTitle>Inline Cite previews</RecordHeaderTitle>
          </div>
          <Button size="sm" variant="outline" className="shrink-0">
            <SaveIcon data-icon="inline-start" />
            Save
          </Button>
        </div>
        <RecordHeaderFacts>
          <Avatar size="sm">
            <AvatarFallback>S</AvatarFallback>
          </Avatar>
          <span className="text-foreground">Scribe</span>
          <MetaLine items={["Edited today at 10:18", <Identifier key="v">rev 12</Identifier>]} />
        </RecordHeaderFacts>
      </div>
      <div className="max-w-reading">
        <Markdown size="document">{NOTE}</Markdown>
      </div>
      <div className="flex max-w-reading flex-col gap-2">
        <Label htmlFor={`${id}-edit`}>Edit the interaction paragraph</Label>
        <Textarea id={`${id}-edit`} defaultValue={EDIT} rows={4} />
      </div>
      <div className="flex max-w-reading flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox id={`${id}-task`} />
          <Label htmlFor={`${id}-task`}>Verify the keyboard path with Nova</Label>
        </div>
        <div className="flex flex-wrap gap-2">
          <CiteChip size="label" icon={<ArrowLeftRightIcon />} label="Release handoff" />
          <CiteChip size="label" icon={<GitPullRequestIcon />} label="TASK-184" />
        </div>
      </div>
    </article>
  )
}

/** The handoff card is the real registry component; its overflow menu is drawn inside this preview boundary. */
function FoundationHandoff() {
  const boundary = useContext(BoundaryElement)
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex flex-col gap-(--sd-gap,0.75rem)">
        <HandoffExample container={boundary} simulate />
        <PermissionExample />
        <RequestExample />
        <PlainQuestion />
      </div>
    </div>
  )
}

/** One drawing of the pair, at a stated density, for the specimen and the comparison grid. */
export function FoundationPair({
  look,
  mode,
  density,
}: {
  look: FoundationChoice
  mode: FoundationMode
  density: FoundationDensity
}) {
  const { type } = useContext(ThemeChoice)
  const draft = look !== "graphite"
  const gap = draft ? "gap-(--sd-gap)" : "gap-3"
  const inset = draft ? "p-(--sd-inset)" : "p-5"
  return (
    <FoundationBoundary
      look={look}
      mode={mode}
      density={density}
      type={type}
      className={`@container flex w-full min-w-0 flex-col rounded-lg border border-border ${draft ? "p-(--sd-gap)" : "p-3"} ${gap}`}
    >
      <div className={`flex min-w-0 flex-col @3xl:flex-row ${gap}`}>
        <NotesPassage gap={gap} inset={inset} />
        <FoundationHandoff />
      </div>
    </FoundationBoundary>
  )
}

const LOOKS: { id: FoundationChoice; label: string }[] = [
  { id: "mint", label: "Mint" },
  { id: "signal", label: "Signal" },
  { id: "graphite", label: "Graphite (shipped)" },
]

/** The interactive specimen: choose a look, a mode and a density; Graphite is the shipped palette beside which to judge. */
export function FoundationPreview() {
  const [look, setLook] = useState<FoundationChoice>("mint")
  const [mode, setMode] = useState<FoundationMode>("dark")
  const [density, setDensity] = useState<FoundationDensity>("regular")
  return (
    <Specimen
      id="theme/foundation-notes-handoff"
      label="Foundation preview (draft): Notes passage and handoff card, simulated"
      wide
    >
      <div className="flex w-full min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup
            size="sm"
            spacing={0}
            value={[look]}
            onValueChange={(v: string[]) => v[0] && setLook(v[0] as FoundationChoice)}
          >
            {LOOKS.map((l) => (
              <ToggleGroupItem key={l.id} value={l.id} aria-label={`Look: ${l.label}`}>
                {l.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            size="sm"
            spacing={0}
            value={[mode]}
            onValueChange={(v: string[]) => v[0] && setMode(v[0] as FoundationMode)}
          >
            <ToggleGroupItem value="dark" aria-label="Mode: dark">
              Dark
            </ToggleGroupItem>
            <ToggleGroupItem value="light" aria-label="Mode: light">
              Light
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup
            size="sm"
            spacing={0}
            value={[density]}
            onValueChange={(v: string[]) => v[0] && setDensity(v[0] as FoundationDensity)}
          >
            {(["compact", "regular", "roomy"] as const).map((d) => (
              <ToggleGroupItem key={d} value={d} aria-label={`Density: ${d}`} disabled={look === "graphite"}>
                {d[0]?.toUpperCase()}
                {d.slice(1)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="type-meta text-muted-foreground">
            Density sets gap and inset. The handoff card's buttons follow its control height; other controls keep their
            default height.
          </span>
        </div>
        <FoundationPair look={look} mode={mode} density={density} />
      </div>
    </Specimen>
  )
}

/** All four draft variants, each beside its graphite neighbour, at regular density. */
export function FoundationMatrix() {
  return (
    <Specimen
      id="theme/foundation-matrix"
      label="Foundation variants and graphite neighbours (draft, regular density)"
      wide
    >
      <div className="grid w-full min-w-0 grid-cols-1 gap-4 @5xl:grid-cols-2">
        {FOUNDATION_PALETTES.flatMap((p) => {
          const look = p.id.includes("-signal-") ? "signal" : "mint"
          const mode = p.mode
          return [
            <div key={p.id} className="flex min-w-0 flex-col gap-1.5">
              <span className="type-label text-muted-foreground">{p.name}</span>
              <FoundationPair look={look} mode={mode} density="regular" />
            </div>,
          ]
        })}
        {(["dark", "light"] as const).map((mode) => (
          <div key={`graphite-${mode}`} className="flex min-w-0 flex-col gap-1.5">
            <span className="type-label text-muted-foreground">Graphite {mode} (shipped, unchanged)</span>
            <FoundationPair look="graphite" mode={mode} density="regular" />
          </div>
        ))}
      </div>
    </Specimen>
  )
}

function NestedSample({ name }: { name: string }) {
  return (
    <div
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background p-3"
      data-nested-sample={name}
    >
      <span className="type-label text-muted-foreground">{name}</span>
      <h3 className="type-heading">Inline Cite previews</h3>
      <p className="type-reading max-w-reading text-foreground">
        A citation is a promise that the reader can get back to the source.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button>Review handoff</Button>
        <Button variant="outline">Save</Button>
      </div>
    </div>
  )
}

/** Nested palettes: a shipped (graphite) palette and a second Foundation look inside a Foundation preview.
 * Each inner boundary must draw its own palette, type scale, radius, density and measure, not the outer ones. */
export function FoundationNested() {
  return (
    <Specimen id="theme/foundation-nested" label="Nested previews: graphite and a second look inside Mint (draft)" wide>
      <FoundationBoundary
        look="mint"
        mode="dark"
        density="roomy"
        className="flex w-full min-w-0 flex-col gap-4 rounded-lg border border-border p-4"
      >
        <NestedSample name="Mint dark, roomy (outer)" />
        <div className="grid min-w-0 grid-cols-1 gap-4 @2xl:grid-cols-2">
          <FoundationBoundary look="graphite" mode="light" className="rounded-lg p-3">
            <NestedSample name="Graphite light (shipped palette, nested)" />
          </FoundationBoundary>
          <FoundationBoundary look="signal" mode="light" density="compact" className="rounded-lg p-3">
            <NestedSample name="Signal light, compact (nested)" />
          </FoundationBoundary>
        </div>
      </FoundationBoundary>
    </Specimen>
  )
}
