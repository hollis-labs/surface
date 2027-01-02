# Surface taste

What Surface and the apps built on it should look and behave like, and why. It is the standing direction for design work: read it before designing or changing a view.

Rules for how a view is built (the registry, type roles, tokens, checks) are in [Building a view](building-a-view.md), [gui.md](gui.md) and [`registry/README.md`](../registry/README.md). This document says what to aim for; those say how.

## Status

This is the direction set on 30 November 2026. It replaces the earlier "Linux rice / Evolved Blade Runner" guide. The theme foundation (Surface Dark and Surface Light, since December 2026 in the Mint look rather than the original graphite accent, Dark/Light/Match system picker, sans chrome, 8/6/5 corners, thin focus line on text fields, quiet neutral window frames, and the `--well`, `--placeholder`, and `--border-raised` roles), core registry primitives (`OverlayPanel`, `OverlayRegion`, `Sidebar`, `FootLine`, `ArrivalMarker`, `Widget`, `WindowControls`, `InlineEdit`, `RecordHeader`, `Timeline`, and full-frame single-tiled windows), and the core Start board are landed; the following remain to be built:

- section 12, content not forms: the views that manage things were built as forms and have not been redone.

Until a part lands, build with what the registry has and do not hand-make the missing part in a module. `CHANGELOG.md` records each piece as it ships; delete its line here when it does.

## 1. What Surface is for

Surface is a personal work environment: a desk of windows that a person and their agents share. It keeps the parts of a desktop that help work, a window manager, tiling, a top bar, a command palette and the keyboard, and drops the parts that do not.

It is built for doing the work: writing, reviewing, deciding, directing agents, moving files. It is not built for watching reports. A screen that only shows numbers about work is the wrong screen.

Test for any view: say what the person does here, then count the steps it takes. If the answer is "looks at it", the view is a widget at most.

It has to fit every app built on it, not one: a personal desk that mounts every module, an app with a few modules and some of its own, a hub used by several people from any device, and a client that uses only the registry as a HUD over a canvas. The rules below hold for a desk app, a plain app and a HUD alike unless they say otherwise.

## 2. Principles

1. **Work first.** Organise a view around the task in front of the person and the next action, not around the data model.
2. **Action in front, detail behind.** The first level shows what matters now and the one next action. Raw inputs, logs, history and payloads sit one step behind.
3. **One frame per level.** Boxes are welcome; boxes inside boxes are not. See section 4.
4. **Calm by default.** Neutral surfaces and no accent hue. Colour means state, never decoration.
5. **Chrome earns its place.** A title is shown once. A control that is rarely used lives in a menu. Nothing is on screen only because it could be.
6. **Built the same way everywhere.** Every app uses the same components, fonts, type sizes and spacing. A header, a row, a chip, a sidebar and a card each have one form; a module does not invent its own. Apps need not look identical: theme, composition and density may differ by app.
7. **Everything can be acted on in place.** Any object that can be referenced has the standard action menu. See section 10.
8. **The agent is a co-driver.** It shares the desk: it can open, arrange, show and ask. It never takes focus from someone typing, and its presence is a quiet line, not a bar.
9. **Keyboard and narrow are first class.** Every flow works from the keyboard and in a narrow window. Nothing is reachable by hover alone.
10. **Show the thing, not a form about it.** A view that manages something shows that thing as it reads or is used, with create, edit and remove placed on it where they apply. A page of labelled fields is the last resort. See section 12.

## 3. Theme

- Two themes: **Surface Dark** and **Surface Light**, drawn in the Mint look (Signal, purple, is the second look; Graphite is the previous default). The picker is Dark, Light or Match system. The other palettes stay in the theme package by id and are not offered in the picker.
- Light is designed, not inverted: it has its own surface steps, borders and shadows.
- Surfaces are neutral greys. Light is a soft grey desk with white raised surfaces. Dark is a neutral near-black with slightly lighter raised surfaces.
- A palette states its surface steps (desk, window, card, popover, well, hairline) and its mode. Light is stated, never inferred from the absence of dark.
- Regions are told apart by a tone step first, a hairline second. In Dark the steps are small, so the hairline does more of the work.
- A shadow is only for something raised above the window: an overlay panel, a popover, a modal. A raised layer always has a raised edge (`--border-raised`), because neither a shadow nor a small tone step reads on a near-black ground.
- There is no accent hue. The primary action is the inverse of the surface: a near-white button in Dark, a near-black one in Light. Focus and selection are a stronger step of the foreground. Links are a quiet blue.
- Colour is for state only (success, warning, attention, destructive, info), and in small amounts: a dot, a chip, an edge.
- A theme defines tokens for roles, never for components. Modules use roles only. If a module needs a state the theme does not name, the theme gains a role; the module does not reach for a raw colour.
- The seven type roles (meta, label, chrome, body, title, heading, reading) keep their sizes, leading and weights. Chrome, that is buttons, tabs, titles and labels, is sans. Monospace is for identifiers, code, paths, key caps and tabular figures. "Mono everywhere" stays as a preference.
- Corners: windows, cards and panels 8, controls 6, chips 5. Tight enough to read as boxy.
- The focused window's frame is one quiet edge, a stronger step of the foreground. No gradient and no glow. A window that is alone on the desk has a plain border.

## 4. Depth: boxy, not nested

The interface has five levels, and one more that floats above them. Each has one way of being drawn.

| Level | What it is | How it is separated |
|---|---|---|
| Desk | The canvas behind windows | The lowest tone |
| Window | One module view | A frame |
| Pane | A region of a window: list, detail, sidebar | A hairline or a tone step, never a box |
| Card | One object or one decision inside a pane | A border |
| Control | Input, button, chip, row | Its own shape |
| Overlay panel | A raised frame floating above a window's content | A raised edge and a shadow. It counts as a window for the rules below: it may hold cards |

Rules:

- Between a window and a control there is at most one bordered container. A card never contains a card.
- A bordered container is the registry `Card`. A module does not draw its own, and neither does a widget.
- Inside a card, use spacing, a divider (solid or dashed) or a section label. Do not frame a section of a card.
- A card may hold a well (`CardWell`): one tone-stepped inset for a piece of content that is quoted or run, such as code, a diff, a reason or an excerpt. A well has no title, no actions and no border of its own, and never holds another well.
- A pane is not a card. Do not draw a rounded border around a pane's content.
- A list is rows on a pane, not rows in a card.
- A title appears once per window.
- The composer is one container: the field is the container. The activity line above it is text, not a bar.

## 5. Windows

- **Full by default.** A module opens full-frame, also when another module is open. Switching modules replaces the one in front instead of squeezing unrelated modules side by side. Closing the window in front returns to the one that was in front before.
- **Tiling is deliberate.** Windows tile when a module declares it (`Tiling: "tile"`, as Terminal does) or when the person arranges them. Several windows being open is not a request to tile.
- **A full-frame window has no title bar row.** Its name is on its tab in the top bar and in its view header. Windows tiled side by side and floating windows keep a title bar, because they need a name and a handle.
- **Its controls stay on the window.** Pop-in and Close (`WindowControls`, Close last) are a small notch on the window's top-right corner. The full click targets and keyboard outlines fit inside the canvas. The top strip just inside a full-frame window belongs to the window manager, so keep view controls clear of it. It comes out when the pointer rests on the window's top edge or when keyboard focus reaches it, never on the way to a view's own button. The same controls are in the menu on the window's tab, and on touch and in a narrow window that menu is the only place.
- **Items open inside their module.** A click peeks the item in an aside beside the list. Enter, or the expand button, opens it as a page with a breadcrumb. A decision is a modal on that window. A reference opens in an overlay panel. On a narrow window every level is a page with a back link. Esc closes the top layer first.
- **Never more than two panes** side by side in a window, plus at most one overlay panel.
- **Pop-out is a choice.** A separate window is opened by modifier-click, middle-click or the item's "Open in new window" button, never by an ordinary click.
- **Nothing takes over.** A window opened by an agent opens behind what the person is doing. Nothing steals focus from someone typing, and nothing the person typed is lost by moving to another window.
- **The command palette takes typing at once.** Opening it puts the caret in its field; its mode buttons never take the first focus.
- **The menu is at most three levels deep,** and the person can reorder it.

## 6. Layers

Things that sit above a window's content come in five kinds. Nothing else is invented per module.

| Kind | Position | Blocks the rest | Use for |
|---|---|---|---|
| Sidebar | Docked to a side, full height, pushes content | No | Structure you use all the time: a roster, a tree, a queue |
| Overlay panel | Floats above the content, inset from every edge, narrower and shorter than its container | No | A tool or context beside the work: a record, a turn's activity, an inspector, filters |
| Popover | Anchored to its trigger, small | No | Menus, pickers, hover previews |
| Modal | Centred on its window | Its window only | One decision |
| Toast | A corner | No | A result that needs no answer |

### Overlay panel

- It is on a higher layer, with a raised edge and a shadow. The content beneath keeps its size and stays usable.
- It is for a glance. If the panel and the content are needed together for longer than that, it docks and becomes a sidebar.
- Widths are `sm`, `md` and `lg`, and never more than half its container. Height follows the content, up to the container less the inset. Its header and footer stay put; the body scrolls.
- It belongs to a window or to the desk. A window's panel never covers another window.
- A view marks the region a panel may cover (`OverlayRegion`), so a panel never sits on the view's header, toolbar or composer.
- It does not trap focus and never dims what is behind it; something that dims is a modal. Esc closes the top one.
- It takes focus only when the person opened it. One opened by an agent or by the app opens without taking focus.
- At most one per window, plus the desk's own. Opening a second replaces the first.
- In a narrow window it becomes a bottom sheet.
- It replaces the edge-attached drawer for things you glance at, starting with a record opened from a cite chip. The edge drawer (`Sheet`) stays for a step that blocks and is too long for a dialog.
- It is not movable.
- A different look, for example a HUD over a game, is a theme or a registry variant, never a restyle at the call site.

### Sidebar

- Use one only when the view cannot work without it.
- There is one `Sidebar` component. A module does not set its own width. Widths are `sm`, `md` and `lg`.
- Every sidebar can be resized by dragging its edge and from the keyboard, and can be hidden. A hidden sidebar leaves a visible handle and has a shortcut.
- Width and hidden state are remembered per view.
- It has a minimum and a maximum width. Below a container width it gives way: the view becomes list, then detail with Back, or the sidebar becomes an overlay panel.
- One sidebar per side. A third thing a view wants beside its content, such as an outline, an inspector or marks, is an overlay panel.

## 7. Cards

A card is one object or one decision. It is never a layout box.

- Kinds: an object card (a record), a decision card (a question or an approval) and a widget (section 8). A one-line receipt after the fact is a row, not a card.
- Every card has the same three bands. Header: a lead (an icon tile or an avatar), the title, a muted meta line, and the menu or Close at the far end. Body: up to three facts as icon-led rows or a small grid, and at most one visual or well. Footer: either quiet facts with a trailing time, or the actions.
- One primary action per card.
- A decision card says why it is in front of you, the reason in a well, directly above its actions. It can always be answered with something other than the offered choices, and it can be set aside without blocking the conversation it came from.
- State on a card is a small chip in the header or one tone edge, not a filled card.
- One size vocabulary everywhere. A size steps `xs`, `sm` and `lg` around `default`; a width is `sm`, `md` or `lg`. No component invents its own names.
- Not cards: the sections of a record, settings groups, panes, empty states, toolbars. Use a section label and spacing.
- A statistic on its own is not a card. If it leads to an action it is a widget; otherwise it is a line of text.

## 8. Widgets

A widget is a small live view of one module, shown outside that module, that tells you its state and lets you take the next step from where you are.

- It is there because you act from it. A widget with no action is a report and does not ship. No charts or totals for their own sake.
- It is a composition of `Card`: a header (icon tile, name, and a meta line saying what it shows and over what period or scope), one body that is a well holding the headline figure or up to five rows, and a footer with the facts or the one action. Its rows are `Item` rows, its dots are `Badge` dots, its facts are a meta line. Figures are monospace and tabular.
- Sizes: `sm` (one fact or one field and one action), `default` (up to five rows and one action), `lg` (a short working view). A count in the top bar is a bar button with a badge, not a widget.
- States: ready, loading, empty, error. An app without the module does not show the widget.
- Selecting a row, or the widget, opens the module at that item. It is readable in two seconds and usable from the keyboard.
- Places: an app's Start, an overlay panel, the agent panel, and the chat stream when an agent puts one in front of you.
- A module offers its widgets; the app and the person choose which to show and where. An agent can show one; it cannot pin one without being asked.
- An app's Start is a board of widgets, not a page of links: a capture field across the top, then the widgets. A board has one primary action in all.
- "Needs you" is the first widget every app has: what is waiting on the person, the one that has waited longest first, with the next action.

## 9. Rows, icons, chips and text

One grammar for list rows, headers and meta lines. The row is the registry `Item`: dense for one line, default for a title and a meta line.

| Element | Means | Rule |
|---|---|---|
| Icon | What kind of thing it is, or an action | Never the only sign of state |
| Dot | Routine state | The `Badge` dot, beside the name, with the state named in the tooltip or the meta line. Never a hand-drawn circle |
| Chip | A state the person may need to act on | At most one per row. Its meaning is its tone, set one way everywhere |
| Text | Names and facts | Facts go in the meta line, separated by " · ", muted, never as chips |
| Count | How many | A plain figure; a badge only when it wants attention |

- **Row:** a lead (icon, avatar or dot), the title, a muted meta line beneath, then one trailing slot: a time, a count, a quiet picker or the one chip. Figures are right-aligned and tabular.
- **Row actions** appear on hover and on focus inside the row, at its trailing edge: up to three icons and the menu. On touch and in a narrow window they are in the row's menu.
- **Text is left-aligned.** A long title truncates or wraps left-aligned, never centred.
- **A status in a table** is an icon with a word, not a filled chip.
- **Header:** the title, the state, the one primary action as a word, icon actions, the menu. Settings such as a model or a mode are meta text or live in the menu.

## 10. Objects and references

- **Every referenceable object is actionable in place.** A cite chip, a note, a draft, a work item or a registry record each offer the same action menu (`<ObjectActionsMenu />`): a quick row of up to three icon actions, then the grouped menu. The same list opens on right-click and from the keyboard. Standard groups: copy (content, link, reference), add to the agent's context, organise (pin, bookmark, note), forward, send to another place, download. A module adds its own with `registerObjectAction`.
- **A reference is a chip.** It keeps the text as written, so a paragraph never reflows when its details load. Hovering shows a small preview whose primary action is View; View, or a click on the chip, opens the record in an overlay panel.
- **A record's header is compact:** one eyebrow line (kind, id, state, actions), the title, and a line of key facts, so the body gets the height.
- **An object added to the agent's context** shows as a removable chip above the composer.

## 11. One skeleton per kind of view

Every view is one of a few kinds and gets that kind's skeleton: the same header, the same place for search, filter, view switch and primary action, the same empty, loading and error states, the same sidebar behaviour.

| Kind | What it is | Examples |
|---|---|---|
| Library and object | A list of things beside the selected one, shown as content | Notes, Drafts, Scratch, Registry, Inbox, Agent Workbench |
| Queue | A collection worked through one at a time | Requests, Approvals, Align |
| Board | Groups of cards you move or act on | Planner, Operations |
| Overview | A summary line, a filter and a grid of cards, one per thing; a card opens its detail | An app's Start; Usage, Fleet and Follow-ups in Operations |
| Browser | Navigating a place, then opening something | Files, Browser, Viewer |
| Conversation | Turns and a composer | Agent chat, the embedded agent |
| Document | One long text | Reader, Writer, a draft being read |
| Canvas | Free placement | Diagram, Workflows, Design |
| Console | A stream | Terminal, Activity |
| Settings | Categories and fields | Settings |

- The header is the shared `ViewHeader`. A view does not build its own bar.
- **Content fills its container.** A view's content takes the full width it is given, inside the standard margins. A fixed-width column with blank space at its sides reads as unfinished and is not used. Where a line of prose would run too long, the layout uses the width, with a second column or a side list, and does not leave it empty.
- Switching how the same data is shown or grouped uses one control everywhere: a single-select `ToggleGroup` in the header's view-switch slot. `Tabs` are for different content, each with its own panel, and are not used to switch views.
- **Library and object.** The library is a sidebar (section 6): search, the rows, and the one way to add. The object has the compact record header (section 10) and its content beneath, at the full width of its pane. A second thing beside it, such as history or an inspector, is an overlay panel. Different facets of one object are `Tabs` only when they are too different or too long to be sections of one page.
- **Overview.** One line that sums up, one filter, then the cards, each built as section 7 says. A card opens its detail in a dialog or an overlay panel, and that is where the thing is managed. An app's Start is an overview whose cards are widgets (section 8).
- Settings is a category list beside its fields, never one long wide form: a field keeps a sensible length and its description sits beside it, so the width is used. It is the one kind of view where fields are the content.
- A view that needs something its skeleton lacks asks for it in the registry; it does not build its own.

## 12. Managing things: content, not forms

A view that lets you create, change and remove things shows the things, not a form for them.

- **The view of a thing is the thing.** A prompt reads as a document, a skill as its instructions, a roster as its tree, a record as its sections. There is no separate edit page and no Edit and Preview pair.
- **Edit where it stands.** Selecting a value, or pressing Enter or F2 on it, turns it into a field in place. Enter or leaving the field commits; Escape cancels. A value that can be edited shows it on hover and on focus, not all the time.
- **On or off is a `Switch` on the row.** A choice among a few is a quiet picker in the row's trailing slot or in the meta line. Neither is a labelled select box.
- **Add where the new thing will appear:** an add control at the head of its section or a quiet row at its end. Choosing from what exists is a picker, not a form.
- **Remove, duplicate, move and export are in the action menu** of the row or the object (section 10). Removing asks first.
- **Long text is edited as a document,** in place, with the text editor. It is never a text box in a form.
- **A dialog is for a step that needs several answers at once or a confirmation:** creating something that needs a name and a starting point, importing, removing. It asks only for what cannot be defaulted; everything else is edited in place afterwards.
- **A value that is wrong says so where it stands,** in one line beneath it. A whole thing that is not valid shows one chip in its header.
- **One way to save per view.** Either each change applies as it is made and can be undone, or changes are held: the header then shows how many, a way to review them one by one, and the one Apply. Held changes are for things that are versioned or take effect somewhere else.
- **Forms remain in two places:** Settings, where the fields are the content, and the short dialog that creates a thing.
- **Narrow and keyboard.** Every control that appears on hover is also on focus, and is always shown in a narrow window or on touch. Tab reaches every value.
- **It stays calm.** Management controls are quiet until wanted: icons at rest are muted, a section has one add control, a row has its trailing slot and its menu. A view where every line carries three visible controls is as hard to read as a form.

## 13. Conversation, activity and history

- **Turns.** Assistant turns are flat inside the conversation; the person's turns are set apart. Name and time belong to the turn header. The conversation scrolls vertically only.
- **Activity is a line.** A turn's tool calls fold into one quiet line of text with a status, a step count and the trail of tools. Selecting it opens that turn's activity in an overlay panel beside the conversation.
- **Small interactions stay small.** An answered question folds to a one-line receipt. Something too big for the stream arrives as a stub the person opens; nothing opens by itself. Reply chips appear only when the agent offers a clear next step.
- **One timeline everywhere:** a turn's activity, a record's history, a request's trail.
  - One line per event, written as a sentence: who, did what, to which object, when. The object is an inline chip that opens it.
  - A thin spine with a small icon or avatar per event. Events group under a day or a turn.
  - Detail sits behind the line: a quote, an output or an error opens in a well beneath it, with the one or two actions that matter, such as re-run or open the full log.
  - A run of similar events folds to "N more".
  - Times are in one column; durations sit between events when they matter.

## 14. Controls

- A text field shows focus with one thin line in a stronger step of the foreground, on its own border, and nothing outside it. Buttons and other controls keep their ring.
- A field can hold its own small control: a picker, an add button, a shortcut hint. The primary action sits beside the field, not inside it.
- A filter is a quiet pill that opens a menu. A tag is a plain chip with a remove.
- Hover, focus, selected, disabled and busy are designed for every control. An enabled primary button must be plainly different from a disabled one without relying on a hue.

## 15. Polish

- What makes a screen good here is polish, a clear hierarchy that can be scanned, and the right density. Originality for its own sake is not a goal.
- A view is not done until it has been rendered, looked at in both themes at 1280 and 390, and revised at least twice. Looking at the result and fixing what is seen is where most of the quality comes from.
- Motion is short and has a reason: something arrived, moved or left. No bounce.
- Loading shows the shape of what is coming. An empty state says what the view is for and offers one action.
- Numbers align right; text aligns left.
- Say it with structure when structure is faster than prose: a comparison as two columns, a process as numbered steps, a claim with the reference that backs it. Outside writing and reading, a wall of text is a design failure.
