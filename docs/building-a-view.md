# Building a Surface view

Start every UI change, including a mock, with the [Surface authoring runbook](authoring.md) and [parts map](parts.md). Use the real controls with fixture data. Check the consumer’s active styles and behavior before accepting a port.

Read [the Surface Design System & Module Standardization Guide](design-system.md)
first for the canonical baseline (`01-agent-chat` surfaces, borders, headers,
sidebars, footers, overlays, and worker migration checklist).

Start from the page type and a populated gallery specimen. Compose the installed
registry components from `@/components/ui/*`; their source is `registry/ui/` and
their generated inventory is `registry/registry.json`. App code owns data and
actions. The registry owns appearance, interaction primitives and variants.

## Typography

Window content defaults to body. Choose a role for the text's purpose, never a
literal size or a module font. `Text` takes `variant` and an optional semantic
`as` element; its native ARIA `role` remains independent.

| Role | Default size / line height | Use |
|---|---|---|
| `meta` | 10 / 14 | Ancillary timestamps and counts; never essential instructions |
| `label` | 11 / 16 | Labels, badges and table headings |
| `chrome` | 12 / 16 | Controls, navigation and list row labels |
| `body` | 13 / 20 | Window default, chat, forms and prose |
| `title` | 15 / 20 | Pane and record titles |
| `heading` | 20 / 28 | Document heading |
| `reading` | 15 / 24 | Dedicated long-form document content |

The sizes above describe the default scale; the tokens use rem and respect text
scaling. `type-<role>` applies the complete role to native text/layout elements.
Use component variants to change a registry component, rather than adding type
classes to its `className`. `Identifier` preserves surrounding metrics and uses
the shared code face. The central all-mono setting also controls body and reading.

`Markdown size="document"` selects reading. Other Markdown uses body. Semantic
h1 uses heading; h2–h6 use title. Inline code inherits size; fenced code uses body.
The shared renderer owns this mapping, including footnotes and tables.

## Shared view kit

| Purpose | Component and supported controls |
|---|---|
| Dense records | `Item size="dense" selected` and `ItemGroup density="dense"` |
| Status | `Badge size="xs" tone` and optional `dot`; `RiskBadge level` |
| Controls | `Input controlSize="xs"`, `Toggle size="xs"`, `TooltipContent density="compact"` |
| Meters | `Progress density="compact" tone` with a meaningful accessible label |
| Actions | `BarButton`, labelled `IconButton`, or Button's `bar`, `tab`, `chrome-icon`, `close` variants |
| View structure | `ViewHeader`, `ViewToolbar`, `SectionLabel`, `MetaLine`, `KeyValueStrip` |
| Drag/drop | `DropZone` and `DockHandle` |
| Local overlays | `WindowScope`, `Dialog`, `Sheet`; `modal={false}` for nonmodal detail |
| Card embedding | Shared cards with `density="inline"`; response failures retain input and offer retry |
| Notifications | `Toast` presentation with the existing notification delivery engine |

Use the `view-kit` gallery section for actual props, variants and failure states.
Place `WindowScope` around each window body with its mounted container. Its
dialogs and sheets block only that window's background, preserve sibling-window
interaction, and restore focus to the invoking control. `scope="desk"` explicitly
requests desk-wide modality. Don't construct a separate portal/focus engine in a
view. Native ARIA attributes remain available on the components.

## Compose, then verify

1. Read the registry inventory and the matching gallery specimen. Reuse the
   component and its named size, tone or density variant.
2. Put placement only in a component's `className`: grid, flex, widths, gaps,
   alignment and margins. No font, colour, padding, radius or shadow overrides.
3. If a required look is missing, add a registry variant or family with specimens
   before using it. Preserve the existing card response and notification engines.
4. Regenerate with `node scripts/ui.mjs build`, sync with
   `node scripts/ui.mjs sync`, and install new items with
   `node scripts/ui.mjs add <name>`. Never hand-edit installed copies.
5. Run `npm run typecheck`, `npm run lint`, `npm run test:style`,
   `node scripts/ui.mjs verify`, and the relevant behavioral tests.
6. Run `npm run audit:rendered -- --out <artifact-directory>`. Inspect the actual
   images at 1280 and 390, including a narrow tile on a wide desk. Also exercise
   your populated module states and open overlays: the gallery audit does not
   cover every module or live state. Check keyboard focus, accessible names,
   text scaling, light/dark and all-mono behavior.

The source baseline is debt, not a budget. New files start clean; new violations
and rewritten allowances fail. Removing violations requires
`npm run style:update` in the same change. It can only reduce the allowance
relative to the reviewed Git base. Rendered audit findings and remaining module
debt must be reported explicitly, not hidden by changing a baseline.
New rendered fixtures start with the approved type roles and no defects. Removed
legacy sizes and clipping allowances must also disappear from the rendered
baseline; `npm run audit:rendered -- --update` only removes that debt.

Consumer apps must pin matching Go/npm/registry releases, refresh their copies
and run upstream-anchored verification in both build and CI. The published Vite
plugin emits the page version and consumed-theme hash; `/api/version` reports
these separately from binary revision, dirty state and Go dependency version.

For review, provide exact commits, check outcomes, populated fixtures and the
screenshots you inspected. Passing static checks alone is not visual acceptance.
