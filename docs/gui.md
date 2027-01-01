# The interface: how it is built and how to change it

Start every UI change, including a mock, with the [Surface authoring runbook](authoring.md) and [parts map](parts.md). Use the real controls with fixture data. Check the consumer’s active styles and behavior before accepting a port.

This is the guide for anyone, person or agent, who builds or changes an interface on Surface. Read it before
you style anything.

The rule everything else follows from: **a look is changed in one place, the registry, and reaches every app
from there.** If you find yourself adjusting a button, a card or a colour inside the app you are working on,
stop: that change belongs in the registry or the theme, not in the app.

## The shape

Three layers. Nothing else is needed to build an app's interface.

| Layer | What it is | Where it lives | How an app gets it |
|---|---|---|---|
| Theme | One stylesheet of tokens: colours, radius, fonts. An app's look is its theme. | `registry/theme/surface.css` | Imported once, after Tailwind |
| Components | Stock shadcn components (style base-nova, on Base UI) and our own: cards, chat, the window manager, the app frame, ADE's overlays, generated surfaces | `registry/ui/` | Copied into the app's source by `scripts/ui.mjs`, never edited there |
| Behaviour | Code that decides and draws nothing: the chat stream and store, the card engine and outcome contract, the GenUI contract and controller | `packages/chat`, `packages/cards`, `packages/genui` | Imported as a package |

The sorting rule: **anything that draws goes through the registry; anything that only decides is a package with
no styles.** Registry components take props and callbacks. They do not import the behaviour packages, fetch, or
know about a server. An app joins the two in a small amount of glue code.

### What a page is made of

| Piece | Registry component | Behaviour | Glue in Surface |
|---|---|---|---|
| The frame (bar, rail, side panel, content) | `app-frame` | none | `web/src/desk/Desktop.tsx` |
| Windows that tile, tab and float | `window-manager` (on flexlayout-react, pinned) | the tree is the server's (`core/internal/desk`) | `web/src/desk/` |
| The agent's conversation | `conversation`, `message`, `markdown`, `prompt-input`, `tool` | `packages/chat` | `web/src/agent/` |
| Cards (notice, question, approval, progress) | `card-frame` and the `card-*` set | `packages/cards`; state is the server's (`core/internal/cards`) | `web/src/cards/` |
| Generated surfaces | `genui-surface` | `packages/genui`; the host is `core/internal/genui` | `web/src/genui/` |
| Pointing, spotlight, guides | `attention-layer`, `guide-bar` | `@hollis-labs/ade-core`; state in `core/internal/ade` | `web/src/ade/` |
| A module's view | whatever it composes from the registry | the module's own | `modules/<id>/web/` |

Every installed component, in every variant and state, is drawn from fixtures in the **Components window**
(`surface.gallery`; source in `web/src/gallery/`). It is developer-only: it is in the apps menu and the palette
with the setting `surface.developer_mode` on, and opens by command (`open.surface.gallery`) or link either way. Design work happens against that window.

## Building a view

A view is registry components arranged with Tailwind utilities, in the theme's names. `registry/README.md` has
the component index. Start with [Building a view](building-a-view.md) for the role and verification contract:

- No raw `<button>`, `<input>`, `<select>` or `<textarea>`. Lint fails the build.
- Text uses the semantic `type-*` roles; window content defaults to `type-body` (13px/20px). Long-form `Markdown size="document"` uses `type-reading` (15px/24px).
- Colours only as tokens (`bg-card`, `text-muted-foreground`, `border-border`). No hex, no `rgb()`, no `oklch()`.
- `className` on a component says where it sits (`w-64`, `flex-1`, `ml-auto`), never how it looks.
- A stylesheet of a view's own is only for what utilities cannot express (rendered Markdown, a diff), written
  with the theme's variables. It never styles a control.

## Changing how something looks

First decide which kind of change it is. The kind decides where the change goes.

| You want | It is a | Change it in |
|---|---|---|
| A different colour, radius, font, or dark/light value, everywhere | theme change | `registry/theme/surface.css` |
| One app to look different from the others | theme override | that app's own stylesheet, overriding the theme's variables under `:root` and `.dark` |
| A component to look different everywhere | component change | its file in `registry/ui/` |
| A component to have another look for some uses (denser, quieter, a warning tone) | new variant | its file in `registry/ui/` |
| Something no component does | new component | a new file in `registry/ui/` |
| The same components arranged differently in one view | layout | the view |

Only the last row is done in the app. Everything else is done in the registry and then synced.

### The steps for a component change, a new variant, or a new component

All of this is in the Surface repository, whichever app prompted it.

1. **Edit or add the file under `registry/ui/`.** One component family per file. Props only: no fetching, no
   imports from `packages/`, no app state. A new look is a variant (a `variant` or `size` value), not a
   `className` at the call site. A component that needs a stylesheet has it beside it with the same name
   (`window-manager.css`). A package it needs at one exact version is pinned in `registry/items.json`.
2. **Build the registry:** `node scripts/ui.mjs build` (or `make ui-build`). This regenerates
   `registry/registry.json` and `registry/r/*.json`. Commit them with the change.
3. **Sync Surface's own copy:** `node scripts/ui.mjs sync`. A new item is added with
   `node scripts/ui.mjs add <name>`.
4. **Add or update its specimen in the gallery** (`web/src/gallery/`): every variant and every state, from
   fixtures, each with its id (`<Specimen id="<section>/<name>">`, in `catalogue.ts` and `specimen-ids.json`). A component that is not in the gallery cannot be designed against or checked.
5. **Look at it.** Open the Components window in dark and light, or run `make ui-shots` and read the images.
   When someone reviews the change live, serve the gallery from your checkout with `make design-preview`
   (below).
6. **Run the checks:** `make lint-web typecheck ui-verify` and `npm test`.
7. **Replace call-site workarounds.** If views were passing `className` to fake the look you just added, change
   them to the variant.
8. **Commit, with the generated files.** One change to the registry, one commit.

### Getting the change into the other apps

A registry change reaches an app when that app syncs.

- **Apps in this repository** share one installed copy (`web/src/components/ui`), so step 3 above is all of it.
- **An app in another repository** reaches it with a Surface release: the change is tagged (`vX.Y.Z`, one
  version for the registry, the npm packages and the Go module), and the app moves to that tag. In the app:
  set `ref` in `ui.lock.json` to the tag and the `@hollis-labs/surface-*` packages to the same version, run
  `npx surface-ui sync` and `npx surface-ui verify`, then commit. Setting up such an app is in
  `registry/README.md`, "An app in its own repository".
- **To see who is behind:** `node scripts/ui.mjs report <app dir...> --registry <this repo>/registry/r`.
- **A behaviour change** (`packages/*`, or the page core in `web/src`) reaches other apps the same way: in a
  release, as the npm packages at the tag's version.

### If you are working in another app and the registry lacks what you need

Do not edit the installed copy: `ui verify` fails the app's CI, on purpose. Do not restyle at the call site.
Instead:

1. Make the change in the Surface repository by the steps above (or ask Surface's owner to, with a
   description of the variant or component and where it is needed).
2. Sync your app.

There is no local-override path. If the change is urgent, the registry change is the urgent thing.

### Taking a newer upstream shadcn component

Replace the file in `registry/ui/` with upstream's (`npx shadcn add <name> -p nova -b base` into a scratch
directory, then copy), review the diff like any other change, and follow the same steps. Our own additions to a
stock component are kept by re-applying them in that review. One seat decides when to take upstream versions.

## Changing the theme

The theme is `registry/theme/surface.css`. Its variable names are stock shadcn's (`--background`,
`--foreground`, `--card`, `--primary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`,
`--radius`, the `--sidebar-*` and `--chart-*` sets) plus three of ours: `--success`, `--warning`, `--info`.
Each has a value under `:root` (light) and under `.dark`. Dark is the class `dark` on `<html>`.

- Changing a value there changes every app that uses the theme.
- An app that should look different overrides the same variables in its own stylesheet, after the import.
  It never restyles a component.
- A new token is added here, with both light and dark values and a `--color-*` line in the `@theme` block so
  Tailwind has a utility for it. Add a token only when no existing one means the same thing.
- The window manager's colours are mapped from these tokens in `registry/ui/window-manager.css`; a new token
  it should follow is mapped there.

## States and forced colors

A state is never only a colour or a fill: forced colors replace every colour and drop fills and shadows, so a
state drawn that way disappears. The theme marks each by shape or a system colour in a `forced-colors: active`
block, keyed on the attribute that carries the state, so a component only has to set the attribute.

- **Pressed, checked, selected, current:** `aria-pressed`, `aria-checked`, `aria-current`, `data-selected`,
  `data-pressed`, `data-active`. In forced colors a Button, Toggle, row, card or tab with one set draws a 2px
  edge (a tab, an underline). A new component sets the attribute and adds its slot to that block.
- **Focus:** a thin accent border on controls; a thin ring set off by a gap where the border is already the accent
  (a filled Button, a checked choice tile); a 2px system outline in forced colors. A selected row's own edge is
  set before the focus outline, so focus still shows on it.
- **Match controls by what every instance carries,** not by `data-slot`: a trigger (a dialog, a tooltip) rewrites a
  Button's or Toggle's slot, so the rules also key on the classes `group/button` and `group/toggle`.
- **Fills drawn as backgrounds** (a progress bar, a meter segment, a badge dot, an avatar, a skeleton, a
  separator) get a system fill or an edge in forced colors.

To check a change, emulate forced colors and tab through every stop of the specimen, comparing each stop focused
with the same stop blurred (a stop with no change has no visible focus); and compare each state with its rest state.

## Adding behaviour

Logic that more than one app needs goes in a package under `packages/`, with tests that run under
`node --test` and no markup or styles. It is joined to registry components in the app's glue. Keep the
registry components free of it: a card component takes `state` and `onRespond`; it does not know there is an
engine or a server.

## The extension points

| To add | Do |
|---|---|
| A card kind of a module's own | Draw it with a new or existing registry component; register the renderer with `registerCard(kind, version, component)` (`web/src/cards/renderers.tsx`); show it from Go with `Host.Cards().Show`. An unregistered kind is drawn as a plain "no renderer" card, never as nothing |
| An action on referenceable objects (`<ObjectActionsMenu />`) | Register a callback hook with `registerObjectAction(actionDef)` from `@hollis-labs/surface-page/sdk` (optionally scoped by `when: (obj) => boolean`), and render `<ObjectActionsMenu object={{ kind, id, title }} />` on any object header, row, or card |
| A choice of nearby destinations for one action (`<NearbyChooser />`) | Pass the legal `targets` and an `onChoose` that runs your command, or take both from a registered object action with `nearbyFromAction(actionId, obj, ctx)`. Return `{ rejected: "reason" }` to refuse. Use `onHighlight` to mark the destination in your own view, and `locate` to accept a drop on it. Your server still decides what is allowed. |
| A menu navigation group or item (up to 3 levels deep) | The app declares its menu (groups, where each view goes, pins) in its metadata, the generated `meta` passed to `mountPage`; without one the page's defaults apply. A module suggests a view's group with `Group` on `module.View` (the app's declaration wins), or calls `registerNavGroup({ id, title, icon, parentId, order })` or `registerNavItem({ id, title, groupId, order, viewId })` from `@hollis-labs/surface-page/sdk`. A declared menu is the whole menu: a view it does not place is left out (still in the palette; listed under "Not in the menu" in the editor; in a last "Unplaced" group in developer mode), and each view has one entry. Users rearrange groups and items live in **Settings → Navigation & Menu**; only their changes are kept, in the app's database (`surface.nav_config`), so they follow them to another browser and the app's later menu changes still reach the rest. The assembly is `web/src/desk/appMenu.ts` |
| A view only developers should find | `DevOnly: true` on `module.View`, or the app's `meta.devOnly`: the view is in the menu, its pins and the palette only with `surface.developer_mode` on. It is about discovery, not access: the view still opens by command, from the agent, the API and a link |
| Per-module autotiling vs full-frame window behavior | Set `Tiling: "tile"` on `module.View` (with `Multi: true`) when multiple windows of the module should autotile side-by-side within that module (e.g., `terminal`); leave `Tiling` unset (`"full"`) so the module opens full-frame by default and replaces the active module on switch |
| A custom drawing for one of the agent's tools in the conversation | Add it to `toolCards` in `web/src/agent/items.tsx` |
| A generated-UI pattern | Not in an app. The three patterns are a reviewed contract owned by Substrate (`genui/`); a new one is a contract change there, then a catalog entry in `core/internal/genui` and a branch in `genui-surface` |
| Something the agent can point at inside a view | `useAnchor(win, name, label)` from `@hollis-labs/surface-page/sdk` |
| A region of the page | A prop of `app-frame`; the frame does layout only |

## Reviewing design work live

Design work is reviewed while it is being done, in the app of the person who asked for it.

- **The designer** serves the gallery from their checkout with hot reload:

  ```sh
  make design-preview HOST=<an address the reviewer can reach> PORT=<port>
  ```

  It prints the URL (`http://<host>:<port>/gallery.html`; `?theme=light|dark`, `&job=<job id>`, `#<section>`;
  `?specimen=<id>` for one specimen alone). The page is the
  Components gallery on its own, from fixtures, with no app and no server, and it may be framed by another
  origin. `HOST=0.0.0.0` listens on every interface. `make design-gallery OUT=<dir>` builds the same page to
  static files.
- **The draft on its own.** The designer marks the sections that show the job's work with the job's id:
  `<Section title="…" draft="d_1234abcd">`. With `job=<id>` in the URL the gallery adds a **Draft** tab, first
  and open, that shows only those sections, wherever they live. The marks are inert elsewhere, so they can stay
  after the merge.
- **The reviewer** sees it in a Design job's window (`modules/design`): the preview fills the window and opens
  on the Draft tab; the bar has the branch/base switch, dark and light, the section picker, Send notes and
  Approve. **Details** opens the rest in a dialog: the notes for the next round (pinned to a section and
  component), the changed files, the rounds, the Designer's replies and the preview URLs. An edit in the
  designer's checkout shows in the window without a refresh.
- **The rounds** go through the agent: `design_request` hands the job to the Design team (a Tether message and a
  manual Torque task), `design_feedback` sends the open notes as the next round, `design_approve` asks the
  owner with an approval card and, on approve, tells the team to merge. The team merges; Surface does not.
  Progress is read from the branch and its pull request. Where messages go is the app's settings
  (`design.*`), never the repository; without them the text is shown to send by hand.

## What is checked

| Check | Catches | Run by |
|---|---|---|
| `ui verify` | An installed component edited in place, behind the registry, missing, or a stray file beside them | CI |
| `git diff --exit-code -- registry` after `ui build` | Registry sources changed without the generated files | CI |
| Lint (`noRestrictedElements`) | A raw control in a view | CI |
| `tsc`, `npm test` | Broken props, broken behaviour | CI |
| `make ui-shots` | Nothing yet by itself: it produces the images a comparison will use | by hand |
| `ui.mjs report` | Apps behind or diverged | by hand |

Registry versions are Surface tags. Screenshot comparison in CI and automatic sync pull requests are planned and not
built.

## Taste, theme and interaction standards

The standing design direction is **[`docs/taste.md`](taste.md)** (*Surface taste*). It was replaced on 30 November 2026 and much of it is not built yet; its Status section lists what is still only a direction. What ships today is the earlier baseline:

1. **Mint (default) and Signal (`registry/theme/surface.css`):**
   - Surface Dark and Surface Light are the Mint look (`--p-accent: #67dfbf` dark, `#08785e` light); Signal is the purple look; Graphite (the previous neutral default) and the earlier palettes stay available by id. Every palette states its surface steps and mode; none is inferred.
   - Shared roles are values in the theme: the type scale (`--type-*`, Inter, rem so text scaling applies), `10px` window/card corners with `7px` controls and `5px` chips (`--radius`, `--sd-control-radius`), a `36px` control height and density steps (`data-density`), a thin focus border in the accent (`--focus-line`) with a system-colour outline in forced colours, and no drawn scrollbars (everything still scrolls). Status colours are state only; there is no orange or dot-grid in the default look.
2. **Spatial & Interaction Conventions:**
   - **Full-frame module switching by default**, with autotiling scoped within modules that declare `Tiling: "tile"` (e.g., `terminal`).
   - **Contained in-module navigation** when clicking items inside a module (modifier-click or pop-out icon opens a new window).
   - **Slide-over `<CiteDrawer />`** opened via the `"View"` action on Cite hover cards (auto-closing the hover card, with boot-time `initCite()` prefetching to prevent layout shift).
   - **Reusable `<ObjectActionsMenu />`** on every referenceable object.
   - **Workflow samples (`surface.workflows`, developer-only)** demonstrating "Show, Don't Tell" architecture exploration, guided repo/prior-art review sessions, and staged fleet operations pipelines.

## Dashboard and nearby choices

With the matching registry theme installed, choose the Parchment palette at the host.
For a scoped preview, call `applyPalette(PARCHMENT, root, "mixed")` from
`@hollis-labs/surface-theme` and return its cleanup from the effect.
Use the SDK from `@hollis-labs/surface-page/sdk` for the layout and the action.

```tsx
<DashboardLayout
  header={heading}
  metrics={<MetricTile label="Active" value={active} tone="info" onSelect={filterActive} />}
  inspector={details}
>
  {feed}
  <NearbyChooser label="Route" presentation="tiles" align="center"
    targets={destinations} onChoose={route} />
</DashboardLayout>
```

Keep the feed in the page's scroll area. The inspector stacks below the feed in a narrow panel.
Each destination has a stable id, label and optional icon, hint or disabled reason.
Use `nearbyFromAction` for a registered action and `locate` for direct drops on the page.
On a miss, tiles stay available for a second choice. Compact mode cancels by default.
Override with `missBehavior="keep-open"` or `"cancel"`. Test Escape, keyboard selection,
and a destination that disappears mid-drag. The command must check eligibility again.

### A wheel of object actions

`RadialActions` offers the same registered object actions as `ObjectActionsMenu` on a wheel of four or eight places,
for a short press-and-drag, a tap or the keyboard. Register the actions once with `registerObjectAction`; the menu, a
nearby chooser and the wheel all read them.

```tsx
import { RadialActions, registerObjectAction } from "@hollis-labs/surface-page/sdk"

registerObjectAction({ id: "notes.open", label: "Open", icon: "external-link", run: (obj) => openNote(obj.id) })
registerObjectAction({
  id: "notes.send",
  label: "Send to…",
  icon: "send",
  children: [
    { id: "pad", label: "Drop Pad", run: (obj) => sendTo("pad", obj.id) },
    { id: "review", label: "Review", when: (obj) => canReview(obj), run: (obj) => sendTo("review", obj.id) },
  ],
})

<RadialActions
  obj={{ kind: "notes.note", id: note.id, title: note.title }}
  count={4}
  layout={["notes.open", "notes.send", null, null]}
  onReceipt={(r) => audit(r.actionId, r.childId, r.ref)}
/>
```

Places run clockwise from the top and are reached by the digits 1 to 8, so a place never moves: a withdrawn action, or a
destination whose `when` is false, keeps its place and is shown disabled with its reason. Pass `layout` (an action id per
place, `{ id, label }` to name one that may be missing, `null` for an empty one) to keep the places across opens; without it the first actions in the registry's order are
used, fixed when the wheel opens. A submenu is an action with `children` (it shows the first four or eight, as many as the wheel has places); the hub is Back inside it and Escape steps back
before it closes. Releasing away from every place or pressing Escape to close returns focus to the trigger.
An outside press cancels and keeps focus on the control you clicked. Pressing blank space returns focus to the trigger.

The action is looked up again when it runs, so one withdrawn or replaced while the wheel was open is refused with a reason
and a retained callback from the old registration cannot fire. One choice runs once. `onReceipt` gets one
`RadialReceipt` (`actionId`, `childId`, `ref`, `kind`, `slot`, `via`) per run, and only for a run that finished; it is not
stored by Surface. An action that needs the owner's confirmation keeps its own (Send to… still asks), and Object Actions owns
what a run answers: `run` may return `{ status: "cancelled" }` when the owner declined and `{ status: "failed", reason }`
when it did not complete (`ObjectActionOutcome`); returning nothing, or `{ status: "done" }`, is done, and a throw is a
failure. Send to… answers once the owner has answered and the send has ended, so a cancelled or refused send leaves no
receipt (`onCancel` hears of the cancelled one). The wheel adds no confirmation of its own.
If the destination provider is removed while confirmation is open, the pending send fails. Choose the destination
again in the current context, even if its label stayed the same.

A submenu's destinations are fixed by id when it opens, like the places of the top level, and found again by id when one is
chosen: a destination that went away while the wheel was open keeps its place, disabled, and the digit for it does nothing;
one that was added waits for the next time the submenu opens; reordering never makes a place mean another destination.

A run belongs to the opening of the wheel that started it. An outside press, Escape or the trigger while a choice is still
working closes the wheel but does not report a cancel (`onCancel` is for work that did not run); the run reports its own end
once, a receipt, a cancel or a failure, and a late end never closes, unbusies or refocuses a wheel that was opened afterwards.
While a choice is running the wheel leaves the keys to whatever is asking the owner. The drawing is the registry item
`radial-menu`; the gallery specimens are `display/radial-actions` and, with the real Send to… and a slow action,
`display/radial-actions-run` (`npm run test:radial-actions`).

### Live panels

Give each source independent loading, error, pagination and last-success state. Cancel
superseded reads and discard late responses. Refresh the affected panel on events.
Manual refresh bypasses the cache when the provider supports it. Refresh all fans out
to the same reads. Show the age of stale fallback data and a retry on the affected panel.
Keep polling opt-in. Before an edit, read fresh detail and check the original field
and revision. Use a provider precondition where available. A preflight read alone
cannot guarantee an atomic write. Never automatically replay a write.
