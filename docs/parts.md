# Finding a Surface part

Start with the [authoring runbook](authoring.md). Names below are lookup keys. Check the selected release for each export and its props. Use the installed page SDK for host services, the theme package for palettes and the registry installer for individual items. The shared module collection supplies complete capabilities such as chat and file browsing.

| Job | Look here first | Verify in context |
| --- | --- | --- |
| Embed a diagram in a document, message or inspector | Registry [`diagram`](../registry/README.md#embedding-a-diagram), gallery `display/diagram`. Use the Diagram module for editing and revisions. | Check labels in the smallest host, allow expanding large graphs, and supply a meaningful title. |
| Select a page, project or category | `item` exports `NavigationRow` and `NavigationBranch`. Use the sidebar primitives to contain them. | One current destination, separate focus state, compact icon and label, no movement on hover. |
| Select a preset or change a setting | `button` choice variant, `toggle-group`, `select`, `switch`, `checkbox`, `field` | A click makes a choice. Show its draft effect, save and discard. Do not use a disclosure chevron for a value change. |
| Search, pick or act near an object | `command`, `popover`, `dropdown-menu`, `context-menu`, `ObjectActionsMenu` | Restore focus on exit. Escape closes one layer. A narrow surface must not clip the menu. |
| Wrap the workspace | `AppFrame`, `SidebarLayout`, `ShellHeader`, `ShellAccount`, `ViewHeader`, `ViewToolbar`, `FootLine` | Share host controls and one frame. A project changes its data. Keep the frame and navigation in place. |
| Detail, editing and feedback | `ReferenceBlock`, `ReferenceInspector`, `cite-card`, `cite-chip`, `record-header`, `inline-edit`, `sheet`, `dialog`, `overlay-panel`, `toast` | Open references in context. Keep details available by keyboard and touch. Use the same object ID for a full-page link. |
| Short drag, direct drop and action menus | SDK `NearbyChooser`, `nearbyFromAction`, `locate`, object actions. Reserve `drop-zone` for file uploads. | Compact misses cancel. Tile misses stay open unless explicitly configured. Check off-target release, direct drop, Escape, retry and rejected target. |
| Choose an object action on a wheel | SDK `RadialActions` (registry `radial-menu`), the same registered object actions as the menu | Four or eight fixed places that never move. Pass `layout` so an action keeps its place when another goes. Check a drag released off every place, Escape and Back out of a submenu, focus on the trigger afterwards, touch, and a disabled or withdrawn action. See `display/radial-actions` and `display/radial-actions-run`. |
| Structured page or edition | SDK `BlockTree`, `BlockColumns`, `BlockRegistry`, `compositionCatalog`, `registerStartWidget` | Keep ordering, stable instance IDs and source settings in a document. Resolve renderers and actions through the host allowlist. Test unknown kinds and access changes. |
| Illustrated collection | `editorial-bar`, `illustrated-cover`, `illustrated-item`, `SidebarLayout`, `BlockColumns` | Use the same content tracks for the title and the reading area. Check crop, focus, thumbnail labels and a long summary. |
| Events and interval counts | `dashboard-header`, `dashboard-feed`, `activity-histogram`, `TimelineGroup` | Preserve empty bins. Use separate controls for opening a record and acting on it. |
| Monitor or queue | SDK `DashboardLayout`, `MetricTile`, registry `WidgetBoard`, `Widget`, `timeline`, `segmented-meter`, `table`, `progress`, `badge`, `empty` | Keep one scroll area. Show last success separately from live state. Verify stale, partial and zero values. |
| Approvals, plans and handoffs | `handoff-card`, `permission-card`, `grouped-request`, `evidence-tray`, `card-*` families | Route the same record through the card's action slot. Test pending, cancel, partial response and retry. |
| Visual identity | `PALETTES`, `applyPalette`, `checkPalette`, registry theme, `Text`, `Identifier`, `SectionLabel` | Check text on ground, cards and hover fills. A selected theme must reach overlays and all registered blocks. |

## Preview the actual composition

Run the Surface gallery with `make design-preview`. Open `gallery.html?specimen=display/nearby` on the printed origin. Substitute `display/dashboard`, `display/columns`, `display/reference`, `display/shell` or `view-kit/navigation-row` for the other examples. The host can use the SDK catalogue's preview ID directly. Try a route and inspect its result. The shell specimen runs without account services. Verify the real account and toolbar in a mounted host. A design canvas can opt into the theme's `bg-design-grid` utility.

## Compose and verify the host

**Dashboard selection.** For tiles that drive an inspector, give MetricTile `selected={item.id === shown.id}` and `onSelect` together. Derive both the current tile and the inspector from the same selection, including the default. The underline and aria-current remain when focus moves to an action. Reserve tone for the data.

**Scroll ownership.** `DashboardLayout` arranges content and stacks the inspector on narrow screens. Give it one bounded scrolling parent. The page theme can disable document scrolling. In a standalone fixture, use this shape with the SDK layout and the host’s existing header and widgets.

```tsx
<div className="flex h-dvh flex-col">
  {shellHeader}
  <main className="min-h-0 flex-1 overflow-auto">
    <DashboardLayout header={heading} metrics={metrics} inspector={activity}>
      {work}
    </DashboardLayout>
  </main>
</div>
```

In a pane use the allocated height instead of `h-dvh`. Allow each intermediate flex child to shrink with `min-h-0`. Add enough items to scroll. Reach the last one over both columns and again when they stack. Avoid a second scroll area inside the feed.

**Links and routing.** Use `NavigationRow href={url}` for links. Omit `href` for buttons. Keep menu and route controls in `actions`, where they are siblings of the link. For a reference that already supports native drag, keep its transfer payload on the link. Pass the drag state from `onDragStart` and `onDragEnd` to `NearbyChooser nativeDrag={dragging}`. Use `iconOnly` with a descriptive `label` for compact actions. Offer the same legal targets and `onChoose` for keyboard, pointer and native drops. No additional drop handlers are needed in the app. Check the link, modified clicks, off-target cancellation, and focus after any confirmation. See `view-kit/navigation-row`.

**Navigation.** Put contextual controls in the `NavigationRow` actions slot and check keyboard focus as well as hover. Keep a primary control visible. In narrow overlay mode `SidebarLayout` manages its own overlay state. Put `SidebarToggle` inside that layout’s context. If the trigger must live in an external shell, use one controlled `Sheet` for the narrow layout and disable the automatic overlay with `narrowBelow={0}`. Share navigation content and selection, render one copy, and check that search opens, takes focus and returns focus on dismissal.

**List and detail.** Install the `sidebar` item with the Surface CLI. See `display/sidebar-and-foot-line` in the gallery, choose Stack, then Tab to a row, shrink the pane, press Enter and use Back. Keep the selected ID and filter in the view. Use the SDK's `useSidebarState` for the wide layout and the registry item's `useSidebarStack` for the transient page.

```tsx
const sidebar = useSidebarState("inbox")
const stack = useSidebarStack() // or "detail" when opening a specific record

function openRecord(id: string) {
  setSelectedId(id)
  stack.setPage("detail")
}

return (
  <SidebarLayout
    stack={stack}
    open={sidebar.open}
    onOpenChange={sidebar.setOpen}
    sizePx={sidebar.sizePx}
    onSizeChange={sidebar.setSizePx}
    sidebarTitle="Inbox"
    sidebar={<InboxList onOpen={openRecord} />}
  >
    <article tabIndex={-1} data-sidebar-entry>
      <Record id={selectedId} />
    </article>
  </SidebarLayout>
)
```

- Call `openRecord` even for the selected row. When a search outside the layout changes the filter, call `stack.revealList()`. The results or empty state appear even if the desktop list was closed. Focus stays in search and the stored preference survives.
- Keep `<SidebarToggle />` mounted inside the layout across widths. Removing it on resize loses keyboard focus. For a window header outside the layout, pass `<SidebarToggle {...stack.toggleProps(sidebar)} />`. This follows the visible pane, including temporary reveals. The layout measures its own container.
- Widening with a row focused keeps that row visible even if the desktop list was closed. Returning to detail on narrow and widening again respects that closed preference. Only a deliberate desktop toggle writes the preference.
- On wide screens the focused pane determines which page survives a resize. On narrow screens Back returns to the previous control in the list. Mark one focusable entry per pane with `data-sidebar-entry` if a specific reading region or action should receive focus. Otherwise the first available tab stop, typically Back, is used. Keep keyboard focus visible.
- Stacked panes stay mounted while hidden. Scope any global shortcuts to the visible pane and use visibility when checking the result. Keep stable row keys and use `SidebarBody` for the scrolling list. Avoid a second resize observer, scroll cache or view-wide focus manager.
- Passing `stack` selects stack mode by default. Existing `narrow="stack"` callers without the hook still use `open` for list and detail. The default without either option is overlay.


**Precise placement.** For `NearbyChooser`, give each valid insertion point an ID, a readable label and an unambiguous hint. Offer “before this block” and “at end of column” including empty columns. Exclude the source and no-op positions. Resolve the nearest block before the column in `locate` and return its target ID. A disabled or unknown block must never fall through to a column move. Use the same targets and `onChoose` for short drags, direct drops and keyboard selection. Keep one undoable operation in the host. Clear highlights on choose and cancel. Avoid a second native drag handler. Verify same-column order, cross-column placement, a miss, Escape, undo and focus return.

**Fidelity.** Compare the reference and mounted page at the same size, palette, sample state and zoom. Check the ground, type, imagery, density and interaction states separately. A segmented meter shows parts of a total. A histogram needs independent values per bin. If the registry has no matching renderer or theme treatment, record that gap with the reference and use the [authoring runbook](authoring.md) before adding a variant. Keep the affected comparison open.

## Two reference compositions

**An authored world.** The shell keeps account and assistant access. A sidebar contains navigation and a block of destination cards. A saved world page uses stable row and column IDs, registered blocks and a theme. The same place can be a detail view and a reference inside another block. Filter private content before constructing either projection. For a board action, let the host return eligible token IDs, give the chooser those IDs and bind direct hit testing through `locate`. A miss must never execute the command.

**A live operations desk.** Choose the registered light Parchment palette. Use the dashboard header and metric slots, widgets for progress and activity, and a contextual inspector. A reference can route a task into a plan or open a launch draft through one action. Keep the command inert in the fixture. A streaming provider replaces the fixture without changing any JSX or CSS. Check [the dashboard recipe](gui.md#dashboard-and-nearby-choices). A bespoke plot, special card or new header arrangement still needs evidence of a supported composition or a registered variant before claiming parity.

## From a reference to a first consumer

Choose a screen and record which version governs its appearance. An isolated interaction demo can prove a behavior while the original application or approved design study still governs typography, artwork and layout. Take both captures with the same data, theme, fonts, viewport, scroll position and zoom. Compare them at natural size and at a narrow width before changing the consumer.

Install the items for the relevant example from the same registry as the installed theme. Sync existing items to pick up the theme utilities and button variants. After installation, verify the consumer and compare the built screen again. Old copied components can look correct while a fresh install fails.

```sh
npx --no-install surface-ui add dashboard-header dashboard-feed activity-histogram
npx --no-install surface-ui add editorial-bar illustrated-cover illustrated-item
npx --no-install surface-ui sync
npx --no-install surface-ui verify
```

**Activity.** Open `gallery.html?specimen=display/activity&palette=parchment`. The example in [dashboard-parts.tsx](../web/src/gallery/dashboard-parts.tsx) uses named exports from each installed item under `@/components/ui/`. Compose `DashboardHeader` in the shell. A `DashboardRecord` can open details independently of its action buttons. Put `DashboardEvent` inside `TimelineGroup`. Pass an ordered array of unique interval labels and finite nonnegative values to `ActivityHistogram`. Supply the total, units and range actions separately. Use it for a compact trend with a visible baseline. For a part of a total use a meter. The optional `bg-dashboard-ground` and `dashboard-metrics` classes belong on the layout host. Keep them off unrelated screens.

**Reading.** Open `gallery.html?specimen=display/illustrated&palette=canopy`. The [illustrated example](../web/src/gallery/illustrated.tsx) works without private art or fonts. Put `IllustratedCover` and `IllustratedColumns` under one `@container`. Use `IllustratedItem` for rows, thumbnails, banners, tiles and featured destinations. Supply the image URL, focal point, visible name and selection action from the app. Use `Button` with `variant="cover"` for controls over art. Keep visible labels and a usable reading order when imagery is absent. The `CANOPY` export from `@hollis-labs/surface-theme` works with `applyPalette`. Hosts can supply Display, Inter and Plex font faces or use the fallbacks. Check both the host and portalled overlays after changing palettes.

## Searching previews

Import `SPECIMENS` and `SpecimenView` from `@hollis-labs/surface-page/gallery`. Find a registry item with `s.item === name || s.alsoShows?.includes(name)`. For a composition, use its `preview` address from the SDK catalogue. A single example can show several controls. Use a session-backed host for Terminal. A static preview must never start a shell.

## Handoff example

- Role and reference — project selection, approved navigation study, desktop and compact panes.
- Component and operation — registry `item` → `NavigationRow` → select project. Presets use `Button` choice → stage configuration.
- Ownership — the theme owns selection colors, the component owns focus and spacing, the host owns the active ID and drafts.
- Evidence — attach reference, rendered specimen, previous consumer and candidate under matching conditions. Include a keyboard pass, a long label and a switch away and back.
- Pending — record any missing state or renderer, the responsible package and the next review. Mark acceptance only when the real consumer passes.

### Stateful views since 0.42

- Import `createSelectionSession` from the page SDK once per selection owner.
  Both panes subscribe with `useSyncExternalStore(session.subscribe, session.getSnapshot)`.
  Pass project, source, mode, revision and object to `select`. Advance the revision
  whenever the object or selection changes. The host classifies local data and
  supplies permission checks. Rules match every declared field. Owner rules win,
  followed by descending priority and then stable ID. `setRules` replaces the
  entire set. Use `undo` to restore the previous set. Pass `places` unchanged to
  RadialActions. Both views invoke the same snapshot's `send` with the chosen
  registration identity. With no argument only a unique rule suggestion may run.
  Recheck permissions in the provider. Call `refresh` on policy changes, `clear`
  on deselection and `dispose` on close. See display/radial-actions-run.
- Use `collectionReference(collection)` for a live pointer. Pass member IDs for
  an explicit subset. Providers must honor meta.selection or decline the request.
- For an asynchronous inspector call `createKeyedRead((key, signal) => api.get(path(key), {signal}))`.
  Subscribe as above, select on key changes, refresh for retry and clear on close.
- `savedColumns` accepts v1 main and side ID lists and migrates unversioned
  slot objects by retaining only their IDs. Call `bindColumns` with an authorized
  resolver per host and pass the resulting columns to BlockColumns. Never hydrate
  a private record just to decide whether to hide it.
- Registry `range-control` exposes RangeControl for numeric settings. See
  controls/range-control. Registry `revision-compare` exposes RevisionCompare
  for aligned images with normalized pins (display/revision-compare). Store
  edits in the host against an expected revision. Terminal accepts a read-only
  transcript without opening a connection (display/terminal). CodeLines is
  demonstrated at display/code-lines.
- For a module-owned local save, declare `ModuleWeb.saveAs` with a stable ID,
  label, optional eligibility predicate and `save(object, ref, context, api)`.
  Its API is bound to the selected module. The page groups available providers
  under `builtin.send-to`, asks for confirmation and refuses a withdrawn provider.
  Use `registerSendTargets` for dynamic recipients. Upgrade the module collection
  with the SDK when migrating apps that depend on local save destinations.

## Window lifetime

On React hosts with Activity, switching modules keeps the state of a visited window until it closes. The desk detaches the hidden body and suspends effects. When the window returns, effects reconnect in its new slot. The desk restores scroll offsets for surviving panes. A replacement list or a new view owns its own position. Older React hosts without Activity retain the unmount behavior. Closing the window, reloading the page or replacing its view can discard component state.

With a matching page, host and registry, InlineEdit protects changed text inside a desk window before Enter. Opening the field alone leaves Close available. Restoring the original text or pressing Escape releases just that field. Use the view's normal `desk.setDirty` for staged changes after Enter. A completed save releases the staged change without discarding a new field edit. Sync the registry copy when upgrading. Avoid input listeners or wrappers that infer draft state from the editor's DOM.

For an editable record start with [Record and timeline](../web/src/gallery/display.tsx) in `gallery.html?specimen=display/record-and-timeline`. Put InlineEdit in RecordHeaderTitle for a name. Use its multiline mode for the description. Keep staged values in the view until Apply, show the previous value with heldPrevious and let Escape cancel just the current field. Keep the action available for a deliberate retry. Use TimelineFold for a reversible disclosure inside a list and TimelineGroup with collapsible for a whole section. Keep one bounded scroll owner around the header and history. DashboardLayout also works with a header and body alone when they need focus reveal during resize.

For a dashboard use DashboardLayout and MetricTile inside a bounded scroll pane. Let the layout reveal keyboard focus when the inspector stacks or the pane shrinks. Avoid a second resize handler or grabbing focus on a response.

Keep pending changes and errors keyed by the object that started the write. Let the originating event handler settle that state even when another window is active. Keep subscriptions and reads in restartable effects. A read on resume must not clear unresolved errors or overwrite a newer decision. Avoid a process-wide cache for a single window's draft. Use durable module storage for work that must survive close or reload.

**Close protection during a write.** An effect that reports unsaved edits pauses while its window is hidden. An ordinary `setDirty(id, false)` during suspension is ignored so that cleanup cannot discard the warning. In the save handler, after the server confirms the write and only if the whole window is clean, call `desk.setDirty(win.id, false, { afterSave: true })`. If edits can continue during saving, compare with the current edit revision before clearing. On failure or a newer edit keep the warning. Never clear from cleanup or an unconditional finally block. Test the tab while another window is in front, before returning. A saved window should close without prompting and a rejected draft should still prompt.

The shell requests a browser warning before leaving a page with unsaved work, including suspended windows. Browsers control whether to display it. Accepting a reload loses memory-only edits. When the host advertises `page_drafts`, an ordinary reload releases only the departing document’s reports. A shared window stays marked while another editor holds a draft. Each browser page guards its own reload. A clean second page can reload without a warning and cannot clear the first page’s draft by reporting clean. A confirmed **window close** still closes that shared window for everyone.

Use the SDK in every view. The page and host handle ownership without a module-generated ID, a custom unload listener or a global dirty reset. Include the matching host and page in your build. Older hosts retain the original shared flag. Closing a process abruptly can prevent a release from reaching the host. See [desk rules](desk-rules.md#draft-ownership).

For example, flag a batch, switch modules and let the save fail. Returning to the batch should show the prior value, error and Retry. Switching batches inside the window is a separate test. Neither path should take focus from the new target.
