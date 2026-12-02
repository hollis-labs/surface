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
- Wrap **only the scrollable body** (e.g., `<Thread>` in Chat, never the bottom dock or composer) in `<OverlayRegion>` so a floating panel is physically contained inside the body area and can **never** overlap a bottom dock or input box at any viewport width.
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
5. **2-Agent Adversarial Visual-Diff Gate (Section 5 below):** Complete with unanimous **PASS** BEFORE deploying to a preview instance or asking for human review.

---

## 5. Populated Side-by-Side Visual-Diff & 2-Agent Review Gate (Mandatory)

Never verify a view on an empty state, error screen (`503 Service Unavailable`), or unpopulated fixture, and **never let the builder self-approve its own work**.

1. **Build an Element Coverage Matrix first:** Parse every element and state in the target pilot example's `out/index.html` + `shots/*.png` + approved overrides into an explicit checklist (**Implement now** vs **File Torque backlog task**). No silent omissions.
2. **Builder implements & captures populated states:**
   - Rebuild the local demo binary (`node examples/run.mjs build --collection-dir <manifold-modules>`) after every `surface` or module edit.
   - Seed real fixtures or intercept `/api/m/<id>/...` routes in headless Chromium with a **realistic, fully populated dataset matching the reference mock** (agency/division/cell grouping, multi-line exceptions, expanded sub-trees, markdown code wells, answered receipts, active overlays with expanded failures, queued items, and loading/loaded Cite states).
   - Capture **`1280×800` Dark**, **`1280×800` Light**, **`390×844` Dark**, and key interactive states (e.g. loading skeleton vs loaded drawer, active tab after clicking inside the window) alongside raw DOM geometry assertions (header heights, gutters, 0px layout shift, 0 page errors).
3. **Independent Adversarial Reviewer audits (read-only, fresh context):**
   - Spin up a separate read-only Reviewer agent that did **not** build the code. Give it ONLY the reference mock PNGs/HTML, the user's approved overrides, and the captured screenshots + raw DOM metrics (never the builder's rationale).
   - Reviewer checks every pixel layer-by-layer (outer shell, header/sidebar alignment, roster contrast & grouping, stream & gutter, overlays & mobile bottom sheet, light mode inversion, Cite zero-shift skeleton) and issues a strict **`PASS`** or **`FAIL`** with an itemized defect list.
4. **Fix at the system layer & loop until unanimous `PASS`:**
   - Whenever a gap stems from a shared primitive or theme token (`AppFrame`, `WindowManager`, `ViewHeader`, `Sidebar`, `Timeline`, `Markdown`, `Card`, `OverlayPanel`, `CiteCard`, `PromptInput`), fix it in `hollis-labs/surface/registry/`, sync/verify (`ui.mjs build && sync && verify`), rebuild, re-capture, and re-submit to the Reviewer.
   - Repeat until **both the Independent Reviewer and the Coordinator agree `PASS`** across every checklist area.
5. **Deploy only after unanimous `PASS`:** Only once static checks, populated captures, and the 2-agent review gate are all green should the build be cross-compiled and deployed for human review.
