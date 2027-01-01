/**
 * The gallery's catalogue: every specimen, by its address. An id is `<section>/<name>`: the gallery
 * tab it is in, then a name unique in that tab, in lower case with hyphens. It is what tools use
 * (`data-gallery-specimen` in the DOM, `?specimen=<id>` for the page of one specimen), so it does not
 * change when a label does. Renaming or removing one is a change to a published address: update
 * specimen-ids.json, which the tests compare with this list, and say so in the changelog.
 *
 * `item` is the registry item the specimen is about (absent for a composition of many); `variant` and
 * `state` say which of the item's variants and states it shows, when it shows one.
 *
 * Plain data with no imports, so it can be read without drawing anything. Every `<Specimen id>` in the
 * gallery is listed here and every entry here is drawn (scripts/gallery-specimens.mjs checks both).
 */

export interface SpecimenEntry {
  /** `<section>/<name>`. */
  id: string
  /** The gallery tab: view-kit, cards, workflows, theme, controls, display, overlays, chat, cite, genui, ade, windows. */
  section: string
  /** The registry item it shows, when it is about one. */
  item?: string
  /** Other registry items demonstrated alongside the primary item. */
  alsoShows?: readonly string[]
  variant?: string
  state?: string
  /** What it shows, in a few words. */
  title: string
}

type Facets = { item?: string; variant?: string; state?: string }
// Keep the primary item stable for tools that group by it. Link controls in
// shared examples so a consumer can discover them by their own registry names.
const related: Record<string, readonly string[]> = {
  "cards/handoff-card-review": ["agent-orb"],
  "chat/conversation": ["tool"],
  "controls/checkbox-switch": ["label", "switch"],
  "controls/toggle": ["toggle"],
  "display/activity": ["dashboard-header", "dashboard-feed"],
  "display/board-primitives": ["lane-tabs"],
  "display/breadcrumb": ["separator"],
  "display/illustrated": ["editorial-bar", "illustrated-item"],
  "display/item-grammar": ["icon-button", "meta-line"],
  "display/record-and-timeline": ["inline-edit", "record-header"],
  "display/sidebar-and-foot-line": ["foot-line"],
  "display/status": ["skeleton", "spinner"],
  "overlays/dialog": ["alert-dialog"],
  "overlays/menus": ["context-menu"],
  "overlays/sheet-popover-tooltip": ["popover", "tooltip"],
  "view-kit/compact-controls": ["dock-handle"],
  "view-kit/control-geometry": ["risk-badge"],
  "view-kit/feedback": ["drop-zone"],
  "view-kit/type-roles": ["identifier", "section-label"],
  "view-kit/view-header": ["key-value-strip"],
}
const entry = (id: string, title: string, facets: Facets = {}): SpecimenEntry => ({
  id,
  section: id.slice(0, id.indexOf("/")),
  ...(related[id] && { alsoShows: related[id] }),
  ...facets,
  title,
})

/** The palettes the Theme tab draws one specimen for (PALETTES in @hollis-labs/surface-theme). */
const PALETTE_IDS = [
  "surface-dark",
  "surface-light",
  "signal-dark",
  "signal-light",
  "graphite-dark",
  "graphite-light",
  "parchment",
  "parchment-dark",
  "canopy",
  "blade-runner",
  "aura",
  "moodpeak",
  "cyberphunk",
  "tokyo-night",
  "catppuccin",
  "gruvbox",
  "nord",
  "kanagawa",
  "everforest",
  "matte-black",
  "hackerman",
  "retro-82",
] as const

/** The states every answerable card kind is drawn in (cards.tsx). */
const CARD_STATES = [
  "open",
  "pending",
  "submitted",
  "canceled",
  "expired",
  "abandoned",
  "superseded",
  "failed",
  "stale",
  "draft-restored",
] as const

const GENUI_PHASES = ["ready", "busy", "pending", "confirmation", "unknown", "accepted", "refused", "stale"] as const

export const SPECIMENS: readonly SpecimenEntry[] = [
  // View kit
  entry("view-kit/type-roles", "Type roles: semantic roles keep their HTML meaning", { item: "text" }),
  entry("view-kit/control-geometry", "Default and compact control geometry", { item: "input" }),
  entry("view-kit/view-toolbar", "View toolbar: primary action, icon actions, overflow", { item: "view-toolbar" }),
  entry("view-kit/view-header", "View header with responsive action overflow", { item: "view-header" }),
  entry("view-kit/item-dense", "Dense interactive rows", { item: "item", variant: "dense" }),
  entry("view-kit/navigation-row", "Settings navigation", { item: "item", variant: "navigation" }),
  entry("view-kit/compact-controls", "Compact controls", { variant: "xs" }),
  entry("view-kit/status-tones", "Status tones on badges and progress", { item: "badge", variant: "tone" }),
  entry("view-kit/card-confirm-inline", "Inline answerable card", { item: "card-confirm", variant: "inline" }),
  entry("view-kit/feedback", "Toast and drop zone states", { item: "toast" }),
  entry("view-kit/response-rejected", "A rejected response keeps its input", { item: "card-prompt", state: "failed" }),
  entry("view-kit/response-rejected-other", "A rejected Other response keeps its input", {
    item: "card-prompt",
    state: "failed",
  }),
  entry("view-kit/window-scope-stacked", "Two modals opened together; only the top is active", {
    item: "window-scope",
  }),
  entry("view-kit/window-scope-siblings", "Two independent window owners", { item: "window-scope" }),
  entry("view-kit/evidence-tray-states", "Staged evidence tray: empty, newer reading, blocked source", {
    item: "evidence-tray",
  }),
  entry("view-kit/evidence-tray-live", "Staged evidence tray: stage, compare, review, simulated receipt", {
    item: "evidence-tray",
    state: "interactive",
  }),

  // Cards
  entry("cards/handoff-card", "Handoff card: two agents, a wave between them, references and actions", {
    item: "handoff-card",
  }),
  entry("cards/handoff-card-checklist", "Handoff card with the checklist shown", {
    item: "handoff-card",
    state: "detail",
  }),
  entry("cards/handoff-card-review", "Handoff card with the review open and a draft message", {
    item: "handoff-card",
    state: "review",
  }),
  entry("cards/handoff-card-notes", "Handoff card with the note picker open", {
    item: "handoff-card",
    state: "picker",
  }),
  entry("cards/handoff-card-narrow", "Handoff card in a phone-width column", {
    item: "handoff-card",
    variant: "narrow",
  }),
  entry("cards/handoff-card-animated", "Handoff card with the animated halo", {
    item: "handoff-card",
    variant: "animated",
  }),
  entry("cards/permission-card", "Permission card: sender, scope, expiry, message and decision", {
    item: "permission-card",
  }),
  entry("cards/permission-card-expired", "Permission card, expired", { item: "permission-card", state: "expired" }),
  entry("cards/permission-card-allowed", "Permission card, allowed once with a message", {
    item: "permission-card",
    state: "allowed",
  }),
  entry("cards/permission-card-declined", "Permission card, declined with a message", {
    item: "permission-card",
    state: "declined",
  }),
  entry("cards/permission-card-narrow", "Permission card in a phone-width column", {
    item: "permission-card",
    variant: "narrow",
  }),
  entry("cards/grouped-request", "Grouped request: three questions with recommended answers, one message, one send", {
    item: "grouped-request",
  }),
  entry("cards/grouped-request-four", "Grouped request: four questions, one changed, with a message", {
    item: "grouped-request",
    variant: "four",
  }),
  entry("cards/grouped-request-review", "Grouped request: reviewing what will be sent", {
    item: "grouped-request",
    state: "review",
  }),
  entry("cards/grouped-request-sent", "Grouped request: sent, the receipt", { item: "grouped-request", state: "sent" }),
  entry("cards/grouped-request-folded", "Grouped request: folded, the draft kept", {
    item: "grouped-request",
    state: "folded",
  }),
  entry("cards/grouped-request-stale", "Grouped request: the source changed, Send waits, the draft kept", {
    item: "grouped-request",
    state: "stale",
  }),
  entry("cards/grouped-request-narrow", "Grouped request in a phone-width column", {
    item: "grouped-request",
    variant: "narrow",
  }),
  entry("cards/grouped-request-plain", "One simple question stays a plain message", {
    item: "grouped-request",
    variant: "plain",
  }),
  entry("cards/opt-in-cards-zoomed", "The three opt-in cards at 200% zoom with long words", {
    item: "permission-card",
    variant: "zoomed",
  }),
  entry("cards/entity-workstream", "Entity card: an Ops workstream", { item: "card-frame", variant: "ops.workstream" }),
  entry("cards/entity-agent", "Entity card: an agent session", { item: "card-frame", variant: "ops.agent" }),
  entry("cards/entity-host", "Entity card: a fleet host", { item: "card-frame", variant: "ops.host" }),
  entry("cards/entity-tracker", "Entity card: a tracker item", { item: "card-frame", variant: "tracker.item" }),
  entry("cards/approval-side-by-side", "Approval: now and after, side by side, with callouts", {
    item: "card-approval",
    variant: "side-by-side",
  }),
  entry("cards/approval-topology", "Approval: architecture now and after", {
    item: "card-approval",
    variant: "topology",
  }),
  ...(["low", "medium", "high"] as const).map((risk) =>
    entry(`cards/approval-risk-${risk}`, `Approval: ${risk} risk`, { item: "card-approval", variant: risk }),
  ),
  entry("cards/approval-confirm-phrase", "Approval: high risk, the second confirm with a typed phrase", {
    item: "card-approval",
    variant: "high",
    state: "confirming",
  }),
  entry("cards/approval-short-values", "Approval: before and after, short values", { item: "card-approval" }),
  entry("cards/approval-long-text", "Approval: before and after, a longer text", { item: "card-approval" }),
  entry("cards/approval-per-change", "Approval per change, all approved", {
    item: "card-approval",
    variant: "per-change",
  }),
  entry("cards/approval-per-change-partial", "Approval per change, 2 of 3 answered", {
    item: "card-approval",
    variant: "per-change",
    state: "partial",
  }),
  entry("cards/approval-open", "Approval waiting for an answer", { item: "card-approval", state: "open" }),
  entry("cards/approval-pending", "Approval while the answer is sent", { item: "card-approval", state: "pending" }),
  entry("cards/approval-approved", "Approval, approved", { item: "card-approval", state: "approved" }),
  entry("cards/approval-declined", "Approval, declined", { item: "card-approval", state: "declined" }),
  entry("cards/approval-expired", "Approval, expired", { item: "card-approval", state: "expired" }),
  entry("cards/approval-superseded", "Approval replaced by a newer card", {
    item: "card-approval",
    state: "superseded",
  }),
  entry("cards/approval-in-column", "Approval in a column of other cards", { item: "card-approval" }),
  ...(["card-confirm", "card-prompt", "card-choice", "card-form", "card-approval"] as const).flatMap((item) =>
    CARD_STATES.map((state) => entry(`cards/${item}-${state}`, `${item}, ${state.replace("-", " ")}`, { item, state })),
  ),
  ...(["info", "success", "warning", "error"] as const).map((tone) =>
    entry(`cards/card-notice-${tone}`, `Notice, ${tone}`, { item: "card-notice", variant: tone }),
  ),
  entry("cards/card-notice-dismissed", "Notice, dismissed", { item: "card-notice", state: "canceled" }),
  ...(["running", "done", "failed"] as const).map((state) =>
    entry(`cards/card-progress-${state}`, `Progress, ${state}`, { item: "card-progress", state }),
  ),
  entry("cards/card-progress-indeterminate", "Progress with no value", { item: "card-progress", state: "running" }),
  entry("cards/card-plan", "Plan with steps in every status", { item: "card-plan" }),
  entry("cards/card-frame-bounded", "A long card in a bounded container: body scrolls, actions stay", {
    item: "card-frame",
  }),
  ...(["unknown-kind", "version-skew", "failed"] as const).map((reason) =>
    entry(`cards/card-miss-${reason}`, `No renderer: ${reason.replace("-", " ")}`, {
      item: "card-miss",
      state: reason,
    }),
  ),

  // Workflows

  // Theme
  entry("theme/palette-in-use", "The palette in use, colour by colour", { item: "theme" }),
  entry("theme/derived-tokens", "The tokens derived from the palette", { item: "theme" }),
  entry("theme/contrast", "How the palette reads (WCAG contrast)", { item: "theme" }),
  entry("theme/sample", "A piece of interface in the palette", { item: "theme" }),
  ...PALETTE_IDS.map((id) => entry(`theme/palette-${id}`, `The ${id} palette`, { item: "theme", variant: id })),
  entry("theme/foundation-notes-handoff", "Looks: Notes passage and handoff card", {
    item: "theme",
    variant: "foundation",
  }),
  entry("theme/foundation-matrix", "Looks: Mint and Signal beside Graphite", {
    item: "theme",
    variant: "foundation-matrix",
  }),
  entry("theme/foundation-nested", "Looks: Graphite and Signal nested inside Mint", {
    item: "theme",
    variant: "foundation-nested",
  }),
  entry("theme/type-mixed", "Type: mono chrome, sans body", { item: "theme", variant: "mixed" }),
  entry("theme/type-mono", "Type: mono everywhere", { item: "theme", variant: "mono" }),
  entry("theme/import-file", "Reading a theme file: the file", { item: "theme" }),
  entry("theme/import-result", "Reading a theme file: what was read", { item: "theme", state: "empty" }),

  // Controls
  ...(["default", "outline", "secondary", "ghost", "destructive", "link", "choice"] as const).map((variant) =>
    entry(`controls/button-${variant}`, `Button, ${variant}, in every size`, { item: "button", variant }),
  ),
  entry("controls/button-icon-sizes", "Icon buttons in every size", { item: "button", variant: "icon" }),
  entry("controls/badge-variants", "Badge in every variant", { item: "badge" }),
  entry("controls/badge-bare-dot", "Badge bare dot across state tones", { item: "badge", variant: "bare" }),
  entry("controls/bar-button", "Bar button: rest, on, pressed, tones, disabled", { item: "bar-button" }),
  entry("controls/kbd", "Key caps", { item: "kbd" }),
  entry("controls/range-control", "Stepped ranges", { item: "range-control" }),
  entry("controls/input-states", "Input: default, disabled, invalid", { item: "input" }),
  entry("controls/input-group", "Input group with an icon and a button", { item: "input-group" }),
  entry("controls/textarea", "Textarea", { item: "textarea" }),
  entry("controls/text-editor", "Text editor for a document's source", { item: "text-editor" }),
  entry("controls/field", "Field: label, description, error", { item: "field" }),
  entry("controls/select", "Select: default, sm, disabled", { item: "select" }),
  entry("controls/checkbox-switch", "Checkbox and switch: off, on, disabled", { item: "checkbox" }),
  entry("controls/toggle", "Toggle and toggle group", { item: "toggle-group" }),
  entry("controls/tabs", "Tabs: default and line", { item: "tabs" }),

  // Display
  ...(["default", "outline", "muted"] as const).map((variant) =>
    entry(`display/item-${variant}`, `Item row, ${variant}`, { item: "item", variant }),
  ),
  entry("display/item-sizes", "Item rows, sm and xs", { item: "item", variant: "sm" }),
  entry("display/item-grammar", "Row grammar: lead, meta line, trailing, hover actions, selected edge", {
    item: "item",
  }),
  entry("display/table", "Table", { item: "table" }),
  entry("display/card", "Card, default and sm", { item: "card" }),
  entry("display/card-well-and-tones", "CardLead, CardWell (plain and tone well), tone edge, selected border", {
    item: "card",
  }),
  entry(
    "display/sidebar-and-foot-line",
    "SidebarLayout (resizable, hideable, narrow overlay/stack), ArrivalMarker, FootLine, compact ViewHeader",
    { item: "sidebar" },
  ),
  entry("display/dashboard", "Dashboard with selectable metrics"),
  entry("display/activity", "Activity by interval and recent events", { item: "activity-histogram" }),
  entry("display/illustrated", "Illustrated collection and reading layout", { item: "illustrated-cover" }),
  entry("display/code-lines", "Cited lines", { item: "code-lines" }),
  entry("display/terminal", "Read-only transcript", { item: "terminal" }),
  entry("display/revision-compare", "Revision pins", { item: "revision-compare" }),
  entry("display/diagram", "DiagramView • automatic layout, lanes and labeled connections", { item: "diagram" }),
  entry("display/nearby", "Route to a nearby destination"),
  entry("display/radial-actions", "Choose an object action on a wheel of four places", { item: "radial-menu" }),
  entry("display/radial-actions-eight", "The same actions on a wheel of eight places", { item: "radial-menu" }),
  entry("display/radial-actions-run", "Send to… and slow work on a wheel", { item: "radial-menu" }),
  entry("display/reference", "Inspect a reference"),
  entry("display/columns", "Registered block columns"),
  entry("display/shell", "Single workspace header"),
  entry("display/widgets", "WidgetBoard and Widget: sm/md/lg, rows and figures, loading/empty/error", {
    item: "widget",
  }),
  entry(
    "display/record-and-timeline",
    "RecordHeader, InlineEdit (heading, multiline, held-change), and Timeline spine with detail wells",
    { item: "timeline" },
  ),
  entry(
    "display/board-primitives",
    "SegmentedMeter, CardProgressRing, CardHoverActions, and narrow LaneTabs for Operations Board",
    { item: "segmented-meter" },
  ),
  entry("display/empty", "Empty state", { item: "empty" }),
  entry("display/scroll-area", "Scroll area", { item: "scroll-area" }),
  entry("display/resizable", "Resizable panels", { item: "resizable" }),
  entry("display/collapsible", "Collapsible, open", { item: "collapsible", state: "open" }),
  entry("display/breadcrumb", "Breadcrumb and separator", { item: "breadcrumb" }),
  entry("display/code-output", "Code output: normal and compact", { item: "code-output" }),
  entry("display/status", "Spinner, skeleton, progress", { item: "progress" }),
  entry("display/avatar", "Avatar sizes and a group", { item: "avatar" }),
  entry("display/diff-view", "Diff on the page", { item: "diff-view" }),
  entry("display/diff-view-card", "Diff in a card", { item: "diff-view" }),
  entry("display/diff-view-narrow", "Diff in a narrow container", { item: "diff-view", variant: "narrow" }),
  entry("display/diff-view-dialog", "Diff in a dialog", { item: "diff-view" }),
  entry("display/diff-view-empty", "Diff with no files", { item: "diff-view", state: "empty" }),

  // Overlays
  entry("overlays/overlay-panel", "OverlayPanel inside OverlayRegion: floating, inset, non-modal", {
    item: "overlay-panel",
  }),
  entry("overlays/dialog", "Dialog and alert dialog", { item: "dialog" }),
  entry("overlays/sheet-popover-tooltip", "Sheet, popover, tooltip", { item: "sheet" }),
  entry("overlays/menus", "Dropdown menu and context menu", { item: "dropdown-menu" }),
  entry("overlays/command", "Command list, inline", { item: "command" }),
  entry("overlays/dialog-body", "Dialog with a scrolling body, over the desk and in a window", { item: "dialog" }),

  // Chat
  entry("chat/conversation", "A conversation: messages, Markdown, tools, a notice", { item: "conversation" }),
  entry("chat/message-variants", "Message, card and flat", { item: "message" }),
  entry("chat/conversation-empty", "Empty conversation", { item: "conversation", state: "empty" }),
  entry("chat/markdown-document", "Markdown, document size", { item: "markdown", variant: "document" }),
  entry("chat/markdown", "Markdown, default size", { item: "markdown" }),
  entry("chat/markdown-extensions", "Markdown extensions: links as chips", { item: "markdown" }),
  entry("chat/composer-empty", "Composer, empty", { item: "prompt-input", state: "empty" }),
  entry("chat/composer-chips", "Composer, known references as chips; the sent turn as written", {
    item: "prompt-input",
    variant: "marks",
  }),
  entry("chat/composer-typing", "Composer, typing with an attachment", { item: "prompt-input", state: "typing" }),
  entry("chat/composer-sending", "Composer, sending", { item: "prompt-input", state: "sending" }),
  entry("chat/composer-disabled", "Composer, disabled", { item: "prompt-input", state: "disabled" }),
  entry("chat/composer-streaming", "Composer while the reply streams", { item: "prompt-input", state: "streaming" }),
  entry("chat/stream-primitives", "Agent chat stream primitives: owner turn, ReceiptRow, StreamStub", {
    item: "message",
  }),

  // Cite
  entry("cite/chip-states", "Cite chip in every state", { item: "cite-chip" }),
  entry("cite/chip-families", "Cite chips coloured by kind family, a URL chip and a Markdown link", {
    item: "cite-chip",
    variant: "family",
  }),
  entry("cite/chip-label", "Cite chip at the label size, standing alone", { item: "cite-chip", variant: "label" }),
  entry("cite/card-ready", "Cite card, ready", { item: "cite-card", state: "ready" }),
  entry("cite/card-states", "Cite card: loading, not found, error", { item: "cite-card" }),
  entry(
    "cite/previews-by-type",
    "Cite hover cards by content type: page, Markdown, code, JSON, image, video, audio, web",
    {
      item: "cite-preview",
    },
  ),
  entry("cite/record-content-tabs", "Cite record head with its address as a link and content tabs (Page · Source)", {
    item: "cite-card",
    variant: "record-header",
  }),
  entry("cite/media-strip", "Media strip under a message: image, video, audio", {
    item: "cite-preview",
    variant: "media-strip",
  }),
  entry("cite/record-header", "Cite record header", { item: "cite-card", variant: "record-header" }),
  entry("cite/hover-card", "A chip with its hover card", { item: "hover-card" }),

  // GenUI
  ...(["approval", "form", "list-detail"] as const).flatMap((pattern) =>
    GENUI_PHASES.map((phase) =>
      entry(`genui/${pattern}-${phase}`, `Generated ${pattern.replace("-", " ")}, ${phase}`, {
        item: "genui-surface",
        variant: pattern,
        state: phase,
      }),
    ),
  ),

  // ADE
  ...(["highlight", "spotlight", "arrow", "select"] as const).map((style) =>
    entry(`ade/attention-layer-${style}`, `Attention layer, ${style}`, { item: "attention-layer", variant: style }),
  ),
  entry("ade/guide-bar-next", "Guide bar, waiting for Next", { item: "guide-bar", state: "running" }),
  entry("ade/guide-bar-action", "Guide bar, waiting for something to be done", { item: "guide-bar", state: "running" }),
  entry("ade/guide-bar-paused", "Guide bar, paused", { item: "guide-bar", state: "paused" }),
  entry("ade/guide-bar-done", "Guide bar, done", { item: "guide-bar", state: "done" }),

  // Windows
  entry("windows/app-frame-bar-modes", "App frame: docked and floating bar", { item: "app-frame" }),
  entry("windows/window-manager", "Window manager: two stacks and a float", { item: "window-manager" }),
  entry("windows/full-frame-notch", "Full-frame single window with ViewHeader and WindowControls corner notch", {
    item: "window-manager",
    variant: "full-frame",
  }),
]

/** One specimen's entry, by id. */
export function specimenById(id: string): SpecimenEntry | undefined {
  return SPECIMENS.find((s) => s.id === id)
}
