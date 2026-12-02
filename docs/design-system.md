# Surface Design System & Module Standardization Guide

This is the canonical implementation standard for all Surface core views and Manifold modules. It resolves drift across earlier design-pilot mocks by standardizing every view on one baseline (**`01-agent-chat`** for ground, borders, radii, headers, sidebars, footers, overlays, and density) and enforcing reuse through shared registry primitives (`@/components/ui/*`).

**Core rule:** Never polish views one-by-one with local styles or custom chrome. If a shared look, spacing, or interaction is missing, add or fix the primitive in `hollis-labs/surface/registry/ui/` (or `registry/theme/surface.css`), sync the registry, and let every view inherit it automatically.

---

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

**Never put two state markers on one card** (e.g., never combine a left tone edge and a colored status badge on the same card).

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
- **Desk top bar (`AppFrame`):** Sits directly on `bg-desk` with **no bottom border** and sans `type-chrome` font (`h-9 pt-0.5 pb-1 px-2`). Active tabs carry a quiet `1px solid var(--primary)` bottom border with square bottom corners and explicit bottom breathing room inside the bar so the underline never touches the window frame below.
- **Window frame (`WindowManager`):** Sits on `bg-background` with `1px border-border` and `rounded-lg` (`8px`), inset `6px` (`--window-gap: 6px`) around the desk (`top: 2px` beneath the top bar).
- **Window header (`ViewHeader compact`):** Height & breathing room `min-h-10 pt-1.5 pb-2 px-3` with `border-b border-border`. In full-frame single-window mode, `window-manager.css` absorbs the top 12px notch strip identically on `ViewHeader`, `SidebarHeader`, and `SidebarPeekHeader` so horizontal hairlines stay unbroken across panes.
- Exact slot order (G2): `leading` (`SidebarToggle` / Back) → `title` (15px, or `breadcrumbs`) → `summary` (11px muted inline) → `viewSwitch` (`ToggleGroup`) → `children` (filters, quiet meta, `size="sm"` controls) → `primaryAction` (1 inverse fill) → automatic vertical hairline `|` → `trailing` icon buttons / `⋯` menu.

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

### E. Floating Overlays (`OverlayRegion` + `OverlayPanel`)
- Wrap **only the scrollable body** (e.g., `<Thread>` in Chat, never the bottom dock or composer) in `<OverlayRegion>` so a floating panel is physically contained inside the body area and can **never** overlap a bottom dock or input box at any viewport width.
- On wide panes (`@4xl`), reserve right padding on the scrollable body (`pr-[424px]`) while the panel is open so reading lines do not run behind it (G15).
- Render non-modal contextual detail (Activity timeline, Usage details, Cite previews) inside `<OverlayPanel><OverlayPanelContent side="right" width="md">` — content-height, `inset-3`, `bg-popover`, `border-border-raised`, `shadow-surface-overlay`, no scrim (becomes a bottom sheet `<480px`).

### F. Timelines (`Timeline`, `TimelineGroup`, `TimelineItem`)
- Always use `Timeline` for activity streams, histories, and trails. Dots/icons and the 1px vertical spine render inside a single centered flex column (`timeline-node`), guaranteeing exact alignment at every zoom/DPR. Pass `active` on the newest item for a solid foreground pin.

### G. Chat, Markdown & Composer (`Conversation`, `Message`, `Markdown`, `PromptInput`)
- Full-width stream (G6) anchored at the bottom (`mt-auto` on `ConversationContent`); paragraphs cap at `72ch` (`--reading-measure`), while code wells and `StreamStub`s span the pane width.
- Owner turns stay left-aligned on `bg-muted` with a 1px `--primary` left border (`<Message from="user">`) and `<MessageHeader who="You" />` inside. Assistant turns use `variant="flat"` directly on `bg-background`.
- **Markdown (`Markdown`):** Fenced code blocks render as borderless recessed `--well` blocks (`bg-well rounded-md px-2.5 py-2 type-chrome type-identifier`) with a quiet hover copy button — no framed language header bars. Inline code uses neutral `bg-muted` (never cyan/chart colors), headings/emphasis stay in neutral foreground, and links use `var(--link)`.
- **Dock & Composer (`PromptInput`):** Activity line, borderless queued rows, and `<PromptInput>` share the stream column with **no separate top border frame** and sit **below** `<OverlayRegion>`. `<PromptInput>` is a single bordered `bg-control` container with **no external submit or queue button**; submit uses `<PromptInputSubmit>` (return icon `↵`, or stop square while streaming with an empty draft) inside `<PromptInputFooter>` on the right, with a compact `queueCount` badge (`bg-attention`) on the return icon whenever messages queue behind active work.

---

## 4. Worker Checklist for Migrating Remaining Modules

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
5. **Populated side-by-side visual diff (Section 5 below):** Complete BEFORE deploying to a preview instance or asking for review.

---

## 5. Populated Side-by-Side Visual-Diff Process (Mandatory)

Never verify a view on an empty state, error screen (`503 Service Unavailable`), or unpopulated fixture, and never rely on code inspection alone to claim parity with a reference mock.

1. **Lock the reference shots first:** Identify the target pilot example's desktop dark, desktop light, and mobile (`390px`) reference PNGs (e.g., `01-agent-chat/shots/{p2-desktop.png,p2-desktop-light.png,p2-mobile.png}`) plus any approved overrides documented in Section 3 (such as the composer's inline return-icon submit with queue badge).
2. **Run a populated capture against the built app:**
   - Rebuild the local demo binary (`node examples/run.mjs build --collection-dir <manifold-modules>`) after every `surface` or module edit.
   - If the module depends on an external backend (e.g., Chat seat host / SSE stream, Ops store, Usage telemetry), seed real test fixtures or intercept the module's `/api/m/<id>/...` routes in headless Chromium with a **realistic, fully populated dataset matching the reference mock** (including multi-line exceptions, expanded sub-trees, markdown code wells, active overlays, queued items, and long scrolling lists).
   - Capture **three viewports**: `1280×800` Dark, `1280×800` Light, and `390×844` Dark.
3. **Inspect side-by-side pixel-level gaps:** Open each captured PNG alongside its reference PNG and verify every layer in order:
   - **Outer shell:** Desk ground (`bg-desk`), borderless top bar + bottom padding under active tab underline, `6px` window gap, window border & radius.
   - **Header & Sidebar:** Single-line height (`40px`), hairline continuity across panes, quiet meta text (no stray bordered chips), balanced padding.
   - **Body / Stream / Cards:** Ground/card/well contrast steps, border thickness/color, typography sizes/weights, 2-line exception rows, markdown well formatting, zero clipping or overlap under scroll.
   - **Overlays & Dock / Footer:** `OverlayPanel` strictly contained inside body `<OverlayRegion>` (zero overlap with dock/composer/footer), wide-pane reading gutter preserved, pinned `FootLine` / composer alignment.
   - **Light mode & Narrow (`390px`):** Explicit `.light` surfaces (desk, window, card, popover, well all invert cleanly), header folding, overlay drawer/bottom-sheet behavior, zero horizontal overflow.
4. **Fix at the system layer first:** Whenever a gap stems from a shared primitive or theme token (`AppFrame`, `WindowManager`, `ViewHeader`, `Sidebar`, `Markdown`, `Card`, `OverlayPanel`, `PromptInput`), fix it in `hollis-labs/surface/registry/`, run `node scripts/ui.mjs build && node scripts/ui.mjs sync && node scripts/ui.mjs verify`, rebuild, and re-run the populated capture until the side-by-side diff is genuinely clean.
5. **Deploy only after green visual diff:** Only once static checks and populated visual diffs pass should the build be cross-compiled and deployed for human review.
