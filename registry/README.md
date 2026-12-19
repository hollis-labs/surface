# The @surface registry

Start every UI change, including a mock, with the [Surface authoring runbook](../docs/authoring.md) and [parts map](../docs/parts.md). Use the real controls with fixture data. Check the consumer’s active styles and behavior before accepting a port.

The one source of interface components for apps built on Surface. It is a
[shadcn registry](https://ui.shadcn.com/docs/registry): components are installed into an app's own source,
where its build sees them and an agent can read them.

```
registry/
  ui/*.tsx            the components (stock shadcn, style base-nova on Base UI, as of shadcn 4.23.0)
  theme/surface.css   the theme: every colour, radius and font a component may name
  registry.json       generated from ui/ by `node scripts/ui.mjs build`
  r/*.json            generated: one file per item, what installers read
```

## The rules

1. **Anything that draws comes from here.** A view is composed from these components. It does not contain a
   raw `<button>`, `<input>`, `<select>` or `<textarea>`, and it does not restyle a component beyond layout
   (width, margin, flex). Lint enforces this.
2. **Copied components are not edited in the app.** `ui verify` fails when an installed file differs from the
   registry. To change a component, or add a variant, change it here and sync.
3. **An app's look is its theme.** Override the theme's variables in the app's stylesheet; never a component.

## Building a view

A view is components from `@/components/ui/*` arranged with Tailwind utilities. That is all of it.

| For | Use |
|---|---|
| Any action | `Button`: `variant` default (the one primary action), `outline`, `secondary`, `ghost` (toolbars, icon buttons), `destructive`, `link`; `size` `xs`, `sm`, default, `lg`, and `icon`, `icon-sm`, `icon-xs` for a lone icon |
| Text entry | `Input`, `Textarea`; `InputGroup` for an input with an icon or button inside; `TextEditor` for a document's source |
| A choice | `Select`, `Checkbox`, `Switch`, `ToggleGroup`, `Tabs` |
| A label and its control | `Field` (with `FieldLabel`, `FieldDescription`, `FieldError`) or `Label` |
| Asking or showing over the page | `AlertDialog` (confirm), `Dialog`, `Sheet`, `Popover`, `Tooltip`, `DropdownMenu`, `ContextMenu`, `Command` (a searchable list) |
| A row in a list | `Item` (with `ItemMedia`, `ItemContent`, `ItemTitle`, `ItemDescription`, `ItemActions`); `Table` for columns |
| Status and small things | `Badge`, `Kbd`, `Spinner`, `Skeleton`, `Progress`, `Separator`, `Empty` (nothing here yet) |
| Regions | `Card`, `ScrollArea`, `ResizablePanelGroup`, `Collapsible`, `Breadcrumb` |
| A change to text files | `DiffView` (below) |

### DiffView: the data it takes

`DiffView files={files}` draws a unified diff that was computed elsewhere (the app's server, git). The data,
all exported from `@/components/ui/diff-view`:

```ts
type DiffLineOp = "context" | "add" | "remove"
interface DiffLine {
  op: DiffLineOp
  text: string
  oldLine?: number
  newLine?: number
  noNewline?: boolean     // the file's last line, with no line break after it ("\ No newline at end of file")
}
interface DiffHunk { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: DiffLine[] }
interface DiffFile {
  path: string            // the new path for a move, the old one for a removed file
  oldPath?: string        // the path before a move
  status: "added" | "modified" | "removed" | "moved"
  hunks: DiffHunk[]       // in order; an added file is all add lines, a removed one all remove lines
  binary?: boolean        // drawn as a one-line summary instead of lines
  tooLarge?: boolean      // likewise
  note?: string           // a muted one-line caption under the file's header ("Only editable fields shown")
  oldLineCount?: number   // the whole file's length: with either, the view counts the unchanged
  newLineCount?: number   //   lines after the last hunk; without both it leaves that row out
}
```

A hunk's numbers are a unified diff's `@@ -oldStart,oldLines +newStart,newLines @@`; a side with no lines
starts at the line it follows (0 at the top). `text` has no leading `+`, `-` or space and no line break. A
line's numbers are counted from its hunk's starts when it has none. `noNewline` is drawn as a quiet row
"\ No newline at end of file" after its line. An app holding unified-diff text (`git diff`, `diff -u`) gets
the same `DiffFile[]` from `parseUnifiedDiff(text)`, which reads the no-newline marker into `noNewline`. The
view draws no surface, border or scroller of its own: place it in a `DialogBody`, a `Card` or a pane that
scrolls. Under 28rem of width (a container query) its gutter is one number column.

Layout and surfaces are Tailwind utilities on plain elements, in the theme's names:

- Colours only as tokens: `bg-background`, `bg-card`, `bg-muted`, `bg-accent`, `text-foreground`,
  `text-muted-foreground`, `text-destructive`, `text-success`, `text-warning`, `border-border`, `ring-ring`.
  No hex, no `rgb()`, no `oklch()`, no `text-[#…]`, no `dark:` pairs of literal colours.
- Sizes from the scale: `text-xs`/`text-sm`/`text-base`, `gap-2`, `p-3`, `rounded-md`. An arbitrary value
  (`w-[230px]`) only for a real layout dimension that the scale lacks.
- `className` on a component is for where it sits (`w-64`, `flex-1`, `ml-auto`, `shrink-0`), never for how it
  looks. If a component needs to look different, that is a variant: add it in `registry/ui` and sync.
- Icons are `lucide-react`.

A stylesheet of a view's own is for what utilities cannot say (rendered Markdown, a diff, a canvas), written
with the theme's variables (`var(--foreground)`, `var(--border)`). It never styles a control.

## Using it in an app

`ui.lock.json` at the app's root names the registry and where components go. In this repository:

```json
{ "registry": "./registry/r", "uiDir": "web/src/components/ui", "items": {} }
```

```sh
node scripts/ui.mjs add button dialog    # install items and what they depend on
node scripts/ui.mjs sync                 # reinstall everything locked, from the registry
node scripts/ui.mjs verify               # CI: fail on an edited, stale, missing or stray file
node scripts/ui.mjs status
```

Surface's page imports the theme from `registry/theme/surface.css` directly (`web/src/index.css`).

### An app in its own repository

Everything comes at one version, the Surface tag (`v0.1.0`, ...): the registry is read from GitHub at that
tag, and the npm packages carry the same version. Moving an app to a new Surface is moving `ref` and the
package versions together.

| What | Package | Is |
|---|---|---|
| The `ui` tool | `@hollis-labs/surface-ui` (bin `surface-ui`) | this repository's `scripts/ui.mjs` |
| The page core | `@hollis-labs/surface-page` (`/sdk` for a module's views, `/gallery`, `/vite`) | `web/src` |
| Behaviour | `@hollis-labs/surface-chat`, `-cards`, `-genui` | `packages/*` |

A Vite + React 19 + Tailwind v4 app:

```sh
npm install @hollis-labs/surface-page react react-dom lucide-react
npm install -D @hollis-labs/surface-ui vite tailwindcss @tailwindcss/vite
npx surface-ui init --ref v0.1.0                    # ui.lock.json: GitHub at the tag, components in src/components/ui
npx surface-ui add theme --for @hollis-labs/surface-page   # the theme, and every item the page draws with
npx surface-ui add card-choice                      # anything else the app's own views use
```

`add` ends with one `npm install --save-exact` line naming every package the installed components import
that `package.json` lacks, each at the version the registry was built with; run it as given. `add --all`
installs every item the registry has at the lock's ref (the Components gallery needs them all). The lock it writes:

```json
{
  "registry": "https://raw.githubusercontent.com/hollis-labs/surface/{ref}/registry/r/{name}.json",
  "ref": "v0.1.0",
  "uiDir": "src/components/ui",
  "items": {}
}
```

What the app sets up itself, all of it once:

- **The `@/` alias** to its source directory, in `vite.config.ts` and in `tsconfig.json` (`"paths": {"@/*":
  ["./src/*"]}`). Components import each other as `@/components/ui/<name>`, and so does the page package:
  it draws with the app's own installed copies, not copies of its own.
- **The Vite plugin**, which keeps the page package out of Vite's pre-bundling (so those imports reach the
  app's components) and pre-bundles what it imports instead:

  ```ts
  import { surfacePage } from "@hollis-labs/surface-page/vite"
  export default defineConfig({
    plugins: [tailwindcss(), surfacePage()],
    resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
    server: { proxy: { "/api": "http://127.0.0.1:<app port>", "/mcp": "http://127.0.0.1:<app port>" } },
  })
  ```

- **The stylesheet**: Tailwind, the installed theme, and a `@source` for the page package's classes
  (Tailwind does not look inside `node_modules`):

  ```css
  @import "tailwindcss";
  @import "./components/surface.css";
  @source "../node_modules/@hollis-labs/surface-page/dist";
  html, body, #root { height: 100%; margin: 0; }
  ```

- **The entry**: `mountPage({ modules })` from `@hollis-labs/surface-page`, with `modules` the views of the
  app's modules by module id. A module's view imports only `@hollis-labs/surface-page/sdk`. The Components
  window is optional: `mountPage({ modules, core: galleryViews })` with `galleryViews` from
  `@hollis-labs/surface-page/gallery`, which needs every registry item installed.

### One specimen on its own page

Every gallery specimen has an id, `<section>/<name>` (`controls/button-outline`, `cards/card-approval-open`):
the `data-gallery-specimen` attribute on it, and an entry in `SPECIMENS` from
`@hollis-labs/surface-page/gallery`, with its `section`, the registry `item` it shows and the `variant` and
`state` when it shows one. An app can draw any one of them alone on a page of its own, which a workbench
frames, one iframe per specimen, palette and width:

```
specimen.html?specimen=<id>&palette=<palette id>&theme=light|dark&type=mixed|mono
```

`palette` is one of `GALLERY_PALETTES` (the default palette when absent); `theme` is the mode (the `dark`
class and colour scheme), the palette's own when absent; `type` is the type style, `mixed` by default. The
specimen fills the frame's width; the page tells the page framing it the specimen's height with
`postMessage({ source: "surface-gallery", specimen, height })`. An unknown id draws "No such specimen".

It draws with the app's own components, so the app installs every item the gallery uses
(`npx surface-ui add --all`, and the `npm install` line it prints), and sets up the alias and plugin as
above. Then three files and a second page in the build:

```html
<!-- specimen.html -->
<!doctype html>
<html lang="en">
  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/specimen.ts"></script>
  </body>
</html>
```

```ts
// src/specimen.ts
import "./specimen.css"
import { mountSpecimen } from "@hollis-labs/surface-page/gallery"

mountSpecimen(document.getElementById("root")!)
```

```css
/* src/specimen.css: the app's stylesheet does as well */
@import "tailwindcss";
@import "./components/surface.css";
@source "../node_modules/@hollis-labs/surface-page/dist";
html, body, #root { height: 100%; margin: 0; }
```

```ts
// vite.config.ts: the page beside the app's own
build: { rollupOptions: { input: { main: "index.html", specimen: "specimen.html" } } },
```

It needs no server and stores nothing. `SpecimenView` (`{ id, palette?, theme?, type?, onHeight? }`) draws
the same thing inside a page of the app's own instead; `mountSpecimen` also puts the palette and mode on
the document, so what a specimen opens over the page (a dialog, a menu) is drawn in them. `pack-check` in
this repository builds exactly this page from the packed tarballs and checks it in a frame.

The page talks to the app's server (`/api`, `/mcp`), a Go binary built on `github.com/hollis-labs/surface`
at the same tag. In CI the app runs `npx surface-ui verify`.

The theme item is installed beside the components directory (`src/components/surface.css`), or into the
lock's `themeDir`. The stock `shadcn` CLI and its MCP server work against the same registry
(`components.json` lists it as `@surface`): `npx shadcn add @surface/button --diff` shows how an installed
file differs.

## Seeing it and checking it

- **The gallery.** Surface's Components window (`surface.gallery`, in the apps menu) draws every installed
  component in its variants and states from fixtures: controls, display, overlays, chat, cards, generated surfaces,
  ADE's overlays and the window manager. Design work happens against it. Its source is `web/src/gallery/`; add a specimen there when you
  add a component or a variant: `<Specimen id="<section>/<name>" label="…">`, with its entry in
  `web/src/gallery/catalogue.ts` and its id in `specimen-ids.json` (`npm test` and `npm run test:gallery-specimens`
  check that they agree). An id is an address tools keep: do not rename one in passing.
  `gallery.html?specimen=<id>` draws one specimen alone.
- **Screenshots.** `make ui-shots` builds studio, opens the gallery and saves one PNG per section in dark and light
  (`OUT=<dir>`; default `$TMPDIR/surface-ui-shots`), with an `index.json`. Nothing compares them yet.
- **Drift across apps.** `node scripts/ui.mjs report <app dir...> [--from <file>] [--registry <dir or URL>] [--json]`
  prints each app's registry, item count, and every item missing, edited in place, behind the registry or unknown
  to it, and any file in the components directory the registry did not put there.

## Changing the registry

Edit or add a file under `ui/`, then `node scripts/ui.mjs build` and commit the generated files with it.
Dependencies are read from each file's imports: a package import becomes an npm dependency, an import of
`@/components/ui/<name>` a dependency on that item. To take a newer upstream shadcn component, replace the
file with upstream's and review the diff like any other change.

### Embedding a diagram

Run `npx surface-ui add diagram` in a Surface app and install any dependencies the installer reports. Use `DiagramView` for a document, tracker, chat message or inspector. The host supplies the data and decides whether to offer a larger view.

```tsx
import { DiagramView, type DiagramBody } from "@/components/ui/diagram"

const path: DiagramBody = {
  nodes: [
    { id: "draft", label: "Draft", kind: "client" },
    { id: "review", label: "Review", kind: "actor", tone: "teal" },
  ],
  edges: [{ from: "draft", to: "review", label: "submit" }],
}

export function ReviewPath() {
  return <DiagramView title="Review path" body={path} />
}
```

Pass a saved v1 JSON string directly as `body` to keep its coordinates, lanes, edge styles and palette. Omit coordinates on all nodes for automatic layout. Set `theme` to `"app"`, `"light"`, `"dark"` or `"neon"` to override the body's theme. Use `showLegend={false}` or `showGrid={false}` for small spaces. The SVG fits its container. Supply `description` to explain the diagram in place of the generated list of nodes and connections.

The component has no storage or service dependency. Mount the Diagram module when you need editing, version history or file export. Both use the same drawing code.
