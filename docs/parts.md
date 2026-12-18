# Finding a Surface part

Start with the [authoring runbook](authoring.md). Names below are lookup keys. Check the selected release for each export and its props. Use the installed page SDK for host services, the theme package for palettes and the registry installer for individual items. The shared module collection supplies complete capabilities such as chat and file browsing.

| Job | Look here first | Verify in context |
| --- | --- | --- |
| Select a page, project or category | `item` exports `NavigationRow` and `NavigationBranch`. Use the sidebar primitives to contain them. | One current destination, separate focus state, compact icon and label, no movement on hover. |
| Select a preset or change a setting | `button` choice variant, `toggle-group`, `select`, `switch`, `checkbox`, `field` | A click makes a choice. Show its draft effect, save and discard. Do not use a disclosure chevron for a value change. |
| Search, pick or act near an object | `command`, `popover`, `dropdown-menu`, `context-menu`, `ObjectActionsMenu` | Restore focus on exit. Escape closes one layer. A narrow surface must not clip the menu. |
| Wrap the workspace | `AppFrame`, `SidebarLayout`, `ShellHeader`, `ShellAccount`, `ViewHeader`, `ViewToolbar`, `FootLine` | Share host controls and one frame. A project changes its data. Keep the frame and navigation in place. |
| Detail, editing and feedback | `ReferenceBlock`, `ReferenceInspector`, `cite-card`, `cite-chip`, `record-header`, `inline-edit`, `sheet`, `dialog`, `overlay-panel`, `toast` | Open references in context. Keep details available by keyboard and touch. Use the same object ID for a full-page link. |
| Short drag, direct drop and action menus | SDK `NearbyChooser`, `nearbyFromAction`, `locate`, object actions. Use `drop-zone` for an actual receiving area. | Compact misses cancel. Tile misses stay open unless explicitly configured. Check off-target release, direct drop, Escape, retry and rejected target. |
| Structured page or edition | SDK `BlockTree`, `BlockColumns`, `BlockRegistry`, `compositionCatalog`, `registerStartWidget` | Keep ordering, stable instance IDs and source settings in a document. Resolve renderers and actions through the host allowlist. Test unknown kinds and access changes. |
| Monitor or queue | SDK `DashboardLayout`, `MetricTile`, registry `WidgetBoard`, `Widget`, `timeline`, `segmented-meter`, `table`, `progress`, `badge`, `empty` | Keep one scroll area. Show last success separately from live state. Verify stale, partial and zero values. |
| Approvals, plans and handoffs | `handoff-card`, `permission-card`, `grouped-request`, `evidence-tray`, `card-*` families | Route the same record through the card's action slot. Test pending, cancel, partial response and retry. |
| Visual identity | `PALETTES`, `applyPalette`, `checkPalette`, registry theme, `Text`, `Identifier`, `SectionLabel` | Check text on ground, cards and hover fills. A selected theme must reach overlays and all registered blocks. |

## Preview the actual composition

Run the Surface gallery with `make design-preview`. Open `gallery.html?specimen=display/nearby` on the printed origin. Substitute `display/dashboard`, `display/columns`, `display/reference`, `display/shell` or `view-kit/navigation-row` for the other examples. The host can use the SDK catalogue's preview ID directly. Try a route and inspect its result. The shell specimen runs without account services. Verify the real account and toolbar in a mounted host. A design canvas can opt into the theme's `bg-design-grid` utility.

## Two reference compositions

**An authored world.** The shell keeps account and assistant access. A sidebar contains navigation and a block of destination cards. A saved world page uses stable row and column IDs, registered blocks and a theme. The same place can be a detail view and a reference inside another block. Filter private content before constructing either projection. For a board action, let the host return eligible token IDs, give the chooser those IDs and bind direct hit testing through `locate`. A miss must never execute the command.

**A live operations desk.** Choose the registered light Parchment palette. Use the dashboard header and metric slots, widgets for progress and activity, and a contextual inspector. A reference can route a task into a plan or open a launch draft through one action. Keep the command inert in the fixture. A streaming provider replaces the fixture without changing any JSX or CSS. Check [the dashboard recipe](gui.md#dashboard-and-nearby-choices). A bespoke plot, special card or new header arrangement still needs evidence of a supported composition or a registered variant before claiming parity.

## Searching previews

Import `SPECIMENS` and `SpecimenView` from `@hollis-labs/surface-page/gallery`. Find a registry item with `s.item === name || s.alsoShows?.includes(name)`. For a composition, use its `preview` address from the SDK catalogue. A single example can show several controls. Use a session-backed host for Terminal. A static preview must never start a shell.

## Handoff example

- Role and reference — project selection, approved navigation study, desktop and compact panes.
- Component and operation — registry `item` → `NavigationRow` → select project. Presets use `Button` choice → stage configuration.
- Ownership — the theme owns selection colors, the component owns focus and spacing, the host owns the active ID and drafts.
- Evidence — attach reference, rendered specimen, previous consumer and candidate under matching conditions. Include a keyboard pass, a long label and a switch away and back.
- Pending — record any missing state or renderer, the responsible package and the next review. Mark acceptance only when the real consumer passes.
