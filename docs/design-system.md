# Surface Design System & Module Standardization Guide

Start every UI change, including a mock, with the [Surface authoring runbook](authoring.md) and [parts map](parts.md). Use the real controls with fixture data. Check the consumer’s active styles and behavior before accepting a port.

This is the canonical implementation standard for all Surface core views and Manifold modules. It resolves drift across earlier design-pilot mocks by standardizing every view on one baseline (**`01-agent-chat`** for ground, borders, radii, headers, sidebars, footers, overlays, and density) and enforcing reuse through shared registry primitives (`@/components/ui/*`).

## First step for every UI change

Before drawing a mock, prototyping an interaction or writing a view, look for the behavior you need.

1. **Check the registry and read the source.** Use the app’s `ui.lock.json` to identify the selected Surface release and installed copies. Search that release’s [inventory](../registry/registry.json), [component source](../registry/ui/), [page SDK](../web/src/sdk/), and [gallery](../web/src/gallery/) by name and behavior. Inspect the closest component’s props, variants, slots and event handlers. An app may have installed only a subset of the registry.
2. **Find a working example.** Inspect the nearest real view, shared module or approved study. Follow the interaction to its implementation. If it only exists in a study or a newer version, identify that difference before calling it a missing primitive. If source is unavailable, say what remains unverified.
3. **Reuse first, then compose.** Use the existing component directly or combine supported primitives through their slots and callbacks. Keep data, eligibility and domain actions in the app. Fix shared styling in the owning registry component or theme. Leave generated copies alone.
4. **Propose only the missing behavior.** If a new component is still needed, pause just that part. Show the gap in the actual screen, the nearest sources, why composition falls short and where the smallest addition belongs. Wait for user confirmation before implementing it.

For example, when a reference needs nearby drop targets, look for `NearbyChooser` in the selected page SDK and inspect the card’s action slot. Check the app’s pinned version before importing anything you find on the main branch. Reuse the card and preserve the app’s existing action handler.

For a short drag, use the [dashboard and nearby choice recipe](gui.md#dashboard-and-nearby-choices). Compact rows cancel a miss. Tiles stay open so the user can finish with a click or keyboard. Verify both a successful drop and a miss in the consuming view. Keep a direct click path and a visible way to cancel.

## Design references

**Accepted baselines.** Chrispian accepted Agent Chat at Basalisk r10, Operations Board at r13, and Files and Requests at r15 on December 3, 2026. The shared shell has a 32px bar and a 4px gap below it. The Board chooses lanes from available pane width, including the space left after opening details. Its narrow header groups title and create, then summary, then controls. Full workstream and activity views use the large window-scoped dialog. Use these running views as implementation references.

**Choosing a reference.** For a module with a pilot example, start with its finished live example and polish notes. Use the corresponding template to identify regions, states and interactions. For a module without a mock, start with the closest accepted running view and its template. Record a module’s acceptance alongside its reference, preview version and intentional differences as the rollout proceeds. Review shared primitive polish and Cite templates after the module pass. Consult the versioned design kit for examples and template specifications.

**Implementing the kit on Basalisk.** The v3 registry inventory describes its cited main-branch revision. In the rollout checkout, use the shared Sidebar for navigation and peeks, and InlineEdit for editable values where its save and cancel behavior fits the view. Preserve explicit Save, Revert and version history for versioned editors. Boards can ship on the existing Card and CardWell; shared edge, color and Cite-template refinements belong to the polish pass. The Report template awaits a real reporting screen.

Open the chat view or Operations from the app menu to review the current implementation. Record the acceptance revision separately from the current deployment and the date of each comparison capture. The r16 module review records populated examples.

**Preserving a list while inspecting an item.** Keep the desktop list in the same `SidebarLayout` as its selection changes. Toggle the preview through the layout’s `open` prop. Moving the list between separate render branches recreates its scroll container and can return a long folder to the top. Files exercises this with a selection deep in a folder.

**Desk tabs.** Use the module label in the top bar and mobile window switcher. Show folder names, subjects and other changing context inside the view. Status indicators may accompany the stable label.

**Inbox actions.** Keep the selected item's actions at the bottom of its pane and let the content above scroll. Requests uses the existing card footer and its pane target. Mail uses the shared footer below the message body. Check with a long item at both desktop and phone widths.

**Grouping header controls.** For a compact header like Requests, use `ViewHeader` with `controlsAlign="start"` to keep the view switch and Filters button beside the count. Start inbox filters collapsed. Expose the expanded state on the button and preserve active filters when the controls close. Place window-level actions in the trailing group.

---

## When a port looks scaled differently

Compare the reference and the running module in the same browser at the same **per-site zoom**, pane width, theme, saved sidebar width and content state. Read the computed root font size on both pages. Chrome remembers zoom per origin. At higher page zoom the layout has fewer CSS pixels available, so lines wrap sooner and a pane can cross a container breakpoint.

Decide what each dimension follows before choosing its unit. Use the shared type roles for text, relative spacing for breathing room around text, and the theme’s named frame sizes for aligned chrome. Let content grow or fold when it needs space. Use pane-width queries for a layout that changes with available room. Apply a reading measure to paragraphs and lists together. Give tables and code their own overflow behavior.

In Agent Chat the 32px desk bar and 40px pane header coincided with 2rem and 2.5rem at a 16px default. At a 20px default those expressions produced 40px and 50px, while the pilot retained its original frame sizes. The session title also inherited the metadata role. The shared theme now owns the frame sizes and Chat gives the session title the body role. The owner confirmed the match at equal zoom and a 16px default.

When a mismatch recurs, toggle populated captures at the same origin-independent settings, then change one input to reveal which sizing rule diverges. Locate the component that owns that relationship and carry its behavior into the registry. Verify the port in the actual module with real content including missing fields, long output and saved pane sizes.

## 1. Surfaces, Borders & Color Discipline

All colors come strictly from semantic theme tokens (`Surface Dark` and `Surface Light`). Never use hex, `rgb()`, `oklch()`, or `chart-*` tokens for UI status or layout.

| Role | Token | Dark | Light | Where to use |
|---|---|---|---|---|
| Desk | `--desk` (`bg-desk`) | `#0b0b0c` | `#e6e6e9` | Outer desk behind windows |
| Window / Pane / Sidebar / Peek / Footer | `--background` (`bg-background`, `bg-sidebar`) | `#111214` | `#f7f7f8` | Window body, left sidebars, right peeks, `FootLine` |
| Card / Stub | `--card` (`bg-card`) | `#17181a` | `#ffffff` | Cards, `StreamStub`, widgets |
| Floating layer | `--popover` (`bg-popover`) | `#1c1d20` | `#ffffff` | `OverlayPanel`, menus, popovers, dialogs |
| Recessed inset | `--well` (`bg-well`) | `#0d0e0f` | `#eeeef1` | `CardWell`, code blocks, recessed `ToggleGroup` tracks |
| Control fill | `--control` (`bg-control`) | `input/30` | `transparent` | Inputs, textareas, selects, checkboxes, outline buttons |
| Hover / Selected row | `--accent` (`bg-accent`) | `#232428` | `#ececef` | Hovered icon buttons, selected `Item` rows |
| Owner turn / quiet fill | `--muted` (`bg-muted`) | `+7.5%` | `+4.5%` | Owner chat turn, ghost hover, icon tile leads |
| Hairline | `--border` (`border-border`) | `9% fg` | `10% fg` | Window frames, headers, sidebars, cards, footers |
| Raised edge | `--border-raised` | `20% fg` | `18% fg` | Hovered cards, `OverlayPanel`, timeline spines |
| Selection / Primary edge | `--primary` (`border-primary`) | `#d6d7da` | `#33353a` | Selected card border, selected `Item` left edge, focus ring |
| Primary button | `--primary-fill` / `--primary-fill-foreground` | `#ececee`/`#111214` | `#1b1c1f`/`#ffffff` | At most ONE filled primary action per view region (G14) |

### State Colors (Exceptions Only — G10/G12)
Routine healthy items carry **no hue** (idle dots, normal cards, healthy rows stay neutral). Color marks exceptions only:
- `info` (`--info`): actively working / running
- `attention` (`--attention`): waiting on the owner (held for review, approval, question)
- `warning` (`--warning`): degraded, stalled, no live agent, approaching a quota limit
- `destructive` (`--destructive`): crashed, failed, exhausted, destructive action
- `success` (`--success`): ready / passed / completed receipt

Give each fact one state marker. A card with a warning edge can name the condition in plain text. Selection and severity may coexist when they describe different facts.

### Choosing the treatment from the data

Start with what the person needs to notice or decide. Identify the field, event or transition that supplies that fact and the region where the person can act on it.

| User question | Treatment |
|---|---|
| Which item am I reading? | Neutral selected row or card edge. Keep the queue title short and expose its full text in detail. |
| What needs me, and why? | Put a labeled attention cue at the decision. A risk badge may express a separate risk; put the explanation or affected change in a recessed well. |
| What changed while I was working? | Keep the current selection stable. In Requests, hold incoming items at the foot of the queue until revealed. Age and event order belong in the trail. |
| Which object does this refer to? | Use the linked object's Cite chip beside the field or action it qualifies. |
| How do the values compare? | Use chart tokens for series identity, label units and pair each series with a matching legend. Differentiate measured and comparison periods with solid and dashed lines. Reserve severity for an actual threshold or outcome. |
| What work remains? | Use a checklist when the record supplies discrete items and completion state. Show progress from those records. Leave free-form summaries as prose. |
| What did the tool return? | Pass authored Markdown through Markdown, including language-tagged fences. Render known source and structured payloads with their declared language. Keep literal logs preformatted with bounded scrolling and copy. |

Use a neutral card frame with a compact header, and let its contents establish hierarchy. A tint or edge belongs to the smallest region that explains the state. Use the available pane width to add card columns before stretching a short metric or trend. In light and dark views, verify that selection, risk and an incoming event can each be recognized by their label, location or shape.

---

## 2. Typography & Radii

### Type Scale (Approved Roles Only — G18)
Never use raw Tailwind text sizes (`text-xs`, `text-sm`, `text-base`, `text-lg`, `text-[...]`) in views or primitives. Use `Text` variants or `type-*` utilities:

| Utility | Size / Leading | Weight | Use |
|---|---|---|---|
| `type-meta` | `10px / 14px` | 400 | Tiny counts, keycaps (`Kbd`) |
| `type-label` | `11px / 16px` | 500 | Timestamps, meta lines, badges, table headers, eyebrows (`+ type-eyebrow`) |
| `type-chrome` | `12px / 16px` | 500 | Buttons, tabs, inputs, list row titles, menu items |
| `type-body` | `13px / 20px` | 400 | Default window text, chat messages, descriptions, forms |
| `type-title` | `15px / 20px` | 600 | Window header titles (`ViewHeader`), peek/panel titles, card headings |
| `type-heading` | `20px / 28px` | 600 | Executive summary / record page heading only |
| `type-reading` | `15px / 24px` | 400 | Long-form documents only |

Use `Identifier` or `type-identifier` (`--type-mono`) strictly for IDs, paths, code, and versions. Use `tabular-nums` on aligned times, sizes, and counts.

### Radii (8 / 6 / 5 Only)
- `rounded-lg` (`8px`): windows, `Card`, `OverlayPanel`, `Dialog`, `StreamStub`
- `rounded-md` (`6px`): controls (`Button`, `Input`, `Textarea`, `PromptInput`), `Item`, `CardWell`, `CardLead`, owner `Message`
- `rounded-sm` (`5px`): `Badge`, `Kbd`, compact buttons (`sm`/`xs`), icon buttons
- `rounded-full`: state dots, avatars, switches only

---

## 3. Canonical Chrome & Layout Primitives

Every module view MUST assemble its chrome exclusively from these shared primitives. **Zero raw `<header>`, `<aside>`, or `<footer>` elements in module views.**

### A. Desk Top Bar, Window Frame & Single-Line Window Header (`AppFrame`, `WindowManager`, `ViewHeader compact`)
- **Desk top bar (`AppFrame`):** Sits directly on `bg-desk` with **no bottom border**, slim `32px` height (`h-8 py-0 px-2`), tight `gap-0.5` icon spacing, and sans `type-chrome` (`12px`) font. Active tabs keep a permanent `bg-accent` fill + flat `1px solid var(--primary)` bottom border with square bottom corners (`rounded-t-sm rounded-b-none`) regardless of where focus moves inside the window. Bar indicators (Bell, Inbox, Account, Drop Pad) are bare icons with zero count badges — Bell and Inbox stay gray when idle and highlight via `BarButton` `tone="attention" | "info"` when items wait.
- **Window frame (`WindowManager`):** Sits on `bg-background` with `1px border-border` and `rounded-lg` (`8px`), inset `6px` (`--window-gap: 6px`) around the desk and `top: 4px` beneath the top bar so breathing room sits strictly between the bar and the window frame. Single-window full-frame mode applies on both desktop and narrow mobile (`390px`) so no duplicate titlebar stacks beneath the top bar.
- **Window header (`ViewHeader compact`):** Exact `40px` height (`min-h-10 py-1.5 px-3`) matching `SidebarHeader` (`h-10`) with one unbroken horizontal `border-b border-border` hairline across panes. Title+summary stay strictly single-line (`flex-nowrap` with `truncate` on long session/item titles) on desktop and fold cleanly into 2 rows on mobile (`< 672px`) with trailing icons pinned to Row 1 and no stray `|` divider.
- Exact slot order (G2): `leading` (`SidebarToggle` / Back) → `title` (15px, or `breadcrumbs`) → `summary` (11px muted inline, truncates cleanly) → `viewSwitch` (`ToggleGroup`) → `children` (filters, quiet meta, `size="sm"` controls) → `primaryAction` (1 inverse fill) → automatic vertical hairline `|` → `trailing` icon buttons / `⋯` menu.

```tsx
<ViewHeader
  compact
  leading={<SidebarToggle />}
  title="Operations"
  summary="4 in flight · 1 held"
  viewSwitch={<ToggleGroup ... />}
  primaryAction={{ id: "new", label: "New workstream", icon: <Plus />, onSelect: ... }}
  trailing={<OverflowMenu />}
>
  <FilterMenu />
</ViewHeader>
```

### B. Resizable, Hideable Sidebars & Right Peeks (`SidebarLayout` + `Sidebar`)
- Both left sidebars and right peeks sit on `--background` (`bg-sidebar`), separated from the main pane by a 1px hairline (`border-border`).
- **Left navigation / roster sidebar:** `SidebarLayout side="left" width="md"` → `<Sidebar>` with `<SidebarHeader>` (exact same height/padding as `ViewHeader compact`), `<SidebarBody>` (`SidebarGroup` + `SidebarGroupLabel` + `Item`), and `<SidebarFooter><FootLine variant="pane">`.
- **Right-hand peek sidebar (`width="peek"`, 360px default, 320–440px range):** `<Sidebar surface="peek">` with:
  1. `<SidebarPeekHeader eyebrow={...} title={...} meta={...} actions={...} />` (pinned with `border-b border-border` so scrolled body content never clips into the subtitle)
  2. `<SidebarBody inset="peek">` (16px padding, scrolling body)
  3. `<SidebarFooter><FootLine variant="peek">` with `size="xs"` outline actions fitting cleanly on one row
- **Narrow viewports:** Navigation sidebars open as an `OverlayPanel` drawer (`<640px`). Peeks open inline inside their card/row (`<860px`, G16).

### C. Pinned Footers (`FootLine` & `ArrivalMarker`)
- Always outside the scroller, on `bg-background` with `border-t border-border`.
- `variant="pane"`: `min-h-8 px-3`, muted word counts on the left (`FootLineCounts`), at most one quiet `variant="ghost" size="xs"` action on the right (`FootLineActions`).
- `variant="peek"`: `px-3 py-2`, compact `size="xs"` peek action row.
- `variant="action-bar"`: `min-h-10 px-3.5`, counts on the left + the window's single filled primary action on the right (moving the primary out of `ViewHeader`).
- Place `<ArrivalMarker />` directly above `<FootLine>` when live updates arrive while the user is working so lists never jump or steal selection.

### D. Cards, Wells & Meters (`Card`, `CardLead`, `CardWell`, `SegmentedMeter`)
- `Card` has `shrink-0` by default (never collapses inside scrolling flex lanes), `1px border-border` on `bg-card`, `rounded-lg`.
- Interactive cards (`interactive`) lift border to `border-border-raised` on hover and take `border-primary` on `selected` (staying on `bg-card` so inset wells keep crisp contrast).
- `CardWell` (borderless `bg-well rounded-md`) is used **only** for recessed content (code/quotes) or exceptional states that need explanation (held, stalled, expiring capacity) — never on every routine card.
- Card actions use `variant="outline"`; only the selected card's primary action takes the filled primary button (G14).

### E. Floating Overlays & Cite Drawers (`OverlayRegion`, `OverlayPanel`, `Cite`)
- Wrap **only the scrollable body** (e.g., `<Thread>` in Chat, never the bottom dock or composer) in `<OverlayRegion>` so the narrow sheet stays above the composer. At wide conversation widths the shared layout reserves a side lane across stream and dock, allowing Activity to use the full pane height.
- On wide panes (`>= 880px`), reserve right padding on the scrollable body so a crisp `24px` reading gutter separates prose from the floating panel (G15). On narrow mobile (`< 480px`), `OverlayPanelContent` anchors flush as a bottom sheet (`bottom: 0`, `maxHeight: 76%`, single crisp `border-border-raised` edge with no focus-glow double border) while the stream reserves bottom clearance so content stays visible above it.
- **Cite drawers & previews:** Use `fullHeight` on the Cite drawer with fixed header row heights and `<Skeleton>` placeholders for header, metadata, tabs, and body (0px outer and internal layout shift between loading and loaded). Cache Cite previews and records in memory with a **10-minute TTL** and include a quiet Refresh icon button to force a fresh read.

### F. Timelines (`Timeline`, `TimelineGroup`, `TimelineItem`)
- Always use `Timeline` for activity streams, histories, and trails. Dots/icons and the 1px vertical spine render inside a single centered flex column (`timeline-node`), guaranteeing exact alignment at every zoom/DPR. Pass `active` on the newest item for a solid foreground pin.
- Expandable steps make the **entire step row clickable** (zero `> Detail` button chips), render `type-chrome` sentences with right-aligned `HH:MM` tabular timestamps, hide leading middots when metadata wraps on narrow widths, auto-open failed steps (`defaultOpen={isError}`), and draw step output directly inside `TimelineItem`'s built-in `CardWell` (never nesting a second collapsible card/modal inside).

### G. Chat, Markdown & Composer (`Conversation`, `Message`, `Markdown`, `PromptInput`)
- Full-width stream (G6) anchored at the bottom (`mt-auto` on `ConversationContent`); paragraphs cap at `72ch` (`--reading-measure`), while code wells and `StreamStub`s span the pane width.
- Owner turns stay left-aligned on `bg-muted` with a 1px `--primary` left border (`<Message from="user">`) and `<MessageHeader who="You" time={...} />` inside. Assistant turns use `variant="flat"` directly on `bg-background` with `HH:MM` timestamps; completed card interactions fold into compact 1-line `<ReceiptRow />`s, and quick-reply chips render as crisp rectangular `<Button variant="outline" size="sm">`.
- **Markdown (`Markdown`):** Fenced code blocks render as borderless recessed `--well` blocks (`bg-well rounded-md px-2.5 py-2 type-chrome type-identifier`) with a quiet hover copy button — no framed language header bars. Inline code uses neutral `bg-muted` (never cyan/chart colors), headings/emphasis stay in neutral foreground, and links use `var(--link)`.
- **Dock & Composer (`PromptInput`):** Compact bordered activity chip (`• Ran shell · 2 steps ⌄`) + matching context chips (`Note Field notes ×`) directly beside it (`Stop` pinned right on the top dock row on both desktop and mobile), borderless queued rows, and `<PromptInput>` share the stream column and sit **below** `<OverlayRegion>`. `<PromptInput>` is a single bordered `bg-control` container with **no external submit or queue button**; submit uses `<PromptInputSubmit>` (return icon `↵`, or stop square while streaming with an empty draft) inside `<PromptInputFooter>` on the right, with a compact `queueCount` badge (`bg-attention`) on the return icon whenever messages queue behind active work.

---

## 4. Worker Checklist for Migrating Remaining Modules

Start each migration with the [registry and source lookup](#first-step-for-every-ui-change). Follow the existing interaction through its handler before replacing any UI.

Before marking a module migration complete, confirm every item:

1. **Zero custom chrome:** No raw `<header>`, `<aside>`, `<footer>`, `<button>`, `<input>`, `<select>`, or `<textarea>`. Every window header uses `ViewHeader compact`, every sidebar/peek uses `SidebarLayout` + `Sidebar` (`SidebarHeader` / `SidebarPeekHeader` / `SidebarBody` / `FootLine`).
2. **Zero restyling or raw tokens:** `className` on registry components sets layout/placement only (`flex-1`, `w-44`, `ml-auto`). No `text-sm`/`text-xs`/`text-[...]`, no hex/rgb, no `chart-*` for status.
3. **One filled primary per region (G14)** and **neutral healthy defaults (G10)**.
4. **Clean static checks (zero new debt):**
   ```sh
   node <surface>/scripts/style-check.mjs --roots modules --baseline style-baseline.json
   npx biome check modules/<id>/web/
   node <surface>/examples/run.mjs typecheck --collection-dir <manifold-modules>
   go test ./modules/<id>/...
   ```
5. Compare the populated port with its finished pilot, or with an approved module of the same kind. Include one interaction that distinguishes the real module from its static example.

## Reviewing a port

Use the same pane dimensions, root font size, zoom and palette for both captures. Compare the relationships that survive content changes: the header and first row, label to metadata, sidebar to body, selection to preview, and action bar to scrolling content. Open the narrow view inside the actual desk. Check the path back to the list and that long content leaves the primary action reachable.

Start with real records in a disposable app when available. A fixture can cover an external service or a state that is hard to reproduce. Identify that fixture in the evidence and record which live paths you verified. An empty view is useful evidence for its empty state. A populated screen and its actions need their own pass.

Before replacing navigation, list the sections and data summaries the running module exposes. Open each section through the port’s visible controls at desktop and phone widths. The Usage pilot covered the overview; the running module also has Trends, Intelligence and Sources. Its ranked capacity and upcoming resets carry information beyond the individual account cards.

A second reviewer can investigate a discrepancy or compare independent captures. Chrispian confirms which deployed views become design baselines. Record the module, preview version, reference and any deliberate differences, so a later port can use the accepted running implementation.


### Reviewing a shared control in an app

Compare the approved study, the registry example and a real consuming view at
the same width, theme and zoom. Check the selected, focused, hovered and
disabled states with real labels and secondary text. Keep alignment stable
when the state changes. Confirm the action still does what its visual cue
suggests. Record the comparison with the change, including any intentional
difference. Installing the registry files alone only verifies distribution.

Use `NavigationRow` to move to a destination. Its active state uses the
selection fill with a contrasting label. Keyboard focus has its own ring.
Use a choice or action control when the user applies a preset to a draft.
