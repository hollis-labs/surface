# Surface authoring runbook

Use this procedure for every interactive study, generated app, module, standalone page, embedded panel and existing view. It applies to Surface's own settings, gallery and design tools. Read the version shipped with the consumer. If its instructions predate this runbook, also read the current procedure and verify every API against the selected version.

## 1. Establish the task and the reference

1. Write down the job, the object, the user's role and the next action. For a monitoring view that might be “find a stalled task, inspect its last update, ask for status without losing the queue.”
2. Open the accepted design. Record its revision, viewport and **pane** width, theme, zoom, data state, selected object, scroll position and interaction to reproduce. Capture the current app under the same conditions before editing. Use fixtures for sensitive or unavailable data.
3. Inventory the shell, navigation, content, inspector, contextual actions, empty and failure states. For each, identify which part already renders it. Include behaviors hidden behind hover, keyboard, drag, long press, compact widths and permissions.
4. Pick the smallest working slice. Keep unrelated features, domain rewrites and new design exploration out of a port. A working click path and visual fidelity are distinct review questions.

## 2. Resolve the actual source

Run in the consumer after its normal dependency installation. Use the repo package manager. These commands use npm.

```sh
node -p 'require("./ui.lock.json").ref'
npx --no-install surface-ui status
npm ls @hollis-labs/surface-page @hollis-labs/surface-theme @hollis-labs/surface-ui
GOWORK=off go list -m github.com/hollis-labs/surface
```

Check for workspace replacements, linked packages and a local registry path. For a deployed app compare its advertised version and embedded assets with the intended build. A branch name, a manifest pin and a successful install each answer a different question. An app without a Go host skips the Go check.

In a separate Surface checkout use the selected tag. Search synonyms and behaviors, including the SDK, before writing JSX.

```sh
git describe --tags --always
rg -in 'nearby|drop.zone|reference|route|handoff' registry/registry.json registry/ui web/src/sdk web/src/gallery
rg -in 'navigation.row|item.dense|choice|dashboard|widget' registry/ui web/src/gallery web/src/sdk
rg -in 'palette|tile|metric|surface-dashboard' registry/theme packages/theme
```

Read the implementation, public export, slot types, default states, CSS tokens and a populated call site. Search shared modules and approved studies next. If found only on a later tag, plan a version update. A missing installed file is insufficient evidence of a missing control. Record a compact mapping with role, selected export, source or specimen, version and any actual gap.

## 3. Choose the owner before implementing

| Need | Source and action |
| --- | --- |
| A copy-installed control or style variant | Look up the item in [registry inventory](../registry/registry.json). Install by item name. For example `npx --no-install surface-ui add item button popover`. Declare additions in the app's installation list or the module's UI requirements so fresh installs reproduce them. |
| Shared host behavior or composition | Check [public SDK exports](../web/src/sdk/index.ts). Import from `@hollis-labs/surface-page/sdk`. Do not deep import a host's private implementation. |
| Typography, color, dimensions, spacing or interaction states | Use [shared tokens](../registry/theme/surface.css), [palette definitions](../packages/theme) and the component's public size, variant, density and tone props. |
| An existing assembly | Bind its props, slots, handlers and data. If a small composition suffices, use it in both the study and the real view. A reusable assembly belongs in a shared module or registered widget. |
| Product policy, records and workflows | The app owns queries, authorization, object identities, decisions, operations and display strings. Keep these behind typed callbacks and data providers. |
| A real gap | Follow section 7 before creating a new implementation. |

Use the [parts map](parts.md) for specific choices. Keep registry items, SDK exports, templates and palette IDs distinct. An SDK control is already reusable even when it has no installable item of its own.

## 4. Compose the real interface in the mock

- Start a fixture in the existing gallery, the app's preview host or a minimal consumer using the same lock, public imports, fonts, shell, palette and styles. Render the same view component that will ship. Supply typed sample records, a controllable clock and local action handlers. Replace those inputs at integration. Never copy the rendered DOM or translate a screenshot into a parallel component tree.
- Use a real shell and layout. Compose existing slots for navigation, main content, inspector and footer. Keep navigation stable when the project changes. Adapt available actions and visible data to permissions. Preserve the user's selection and the origin for back or close. A new persistent destination can own a tab. A detail that returns to the same task uses the inspector or an overlay.
- Use structural elements only to group, label and place components. A semantic section or flex wrapper is fine. Do not make one into a button, card, chart, badge, switch, popover, drawer, tooltip, split handle or focus manager. No private element library, copied JSX, click handlers on generic containers or raw interactive HTML. Bind supported icons through component slots. An app-specific data visualization or canvas needing a renderer goes through the same gap process.
- For a section caption, use SectionLabel as in display/record-and-timeline. Keep typography modifiers off component className. A shared type utility applied to a component still overrides its role.
- For an inspector that writes, try display/dashboard. Pin a metric, change the selection during the save, then return and retry. A single CardWell holds the prior status or the reason for failure. CardFooter keeps one action mounted through the response. Keep pending and failure state by object. Never apply a reply to whatever happens to be selected later.
- [ ] In a short window, scroll to the decision and use the pointer. Switch away while pending and return after both refusal and success. Check that the original decision and the reason are still in view at the same scroll position. Repeat at phone and desktop widths with realistic wrapping. Keyboard focus recovery alone can hide a moving button.
- Use one scroll owner for a continuous page. An independently scrolling inspector needs its own bounded height. Keep persistent actions reachable. Use container width to stack auxiliary content and collapse rails at narrow sizes. A long title, changed status or hover must not move the next action. Let users recover the rail and exit every transient mode.
- For an interaction draft, test the real command contract with an inert fixture implementation. Show the actual effect, cancellation, pending, rejection and retry. A study may simulate the server. It must use the real control. If the capability has yet to exist, label that area as a documented gap and leave it out of acceptance.
- Publish synthetic review material with a stable URL. Include enough context to reproduce it. Keep private records, credentials, internal paths and application names out of public framework fixtures.

## 5. Apply the theme once

1. Select the host palette. A scoped preview applies a palette to its own root using the theme package and returns the cleanup on unmount. Check that portals use the correct theme and window owner. Verify switching back restores the original host.
2. Import the installed theme once in the app entry stylesheet. Keep framework source discovery, reset and root sizing there. If an app requires a distinct identity, select or register a named palette. The only app stylesheet exception for branding is an approved root-only mapping of existing semantic variables in the entry file, with light and dark values. Shared color decisions belong in the theme package.
3. Use typography roles and semantic status tones. Use component placement props for width, alignment, grid and flex. No literal colors, raw font sizes, custom control padding, private shadow or radius scales, utility painting of controls, descendant selectors, CSS modules, inline paint, style injection, extra skins, copied study styles or overrides targeting generated markup. Dynamic dimensions must use the owning component's layout API.
4. Verify a real menu, selected row, focus ring, disabled control, tooltip, overlay, chart and error state against both supported modes. Inspect the winning computed rule. If a selector in the app supplies the appearance, trace it to the owner and remove it. Changing the palette must change the actual view.
5. A saved template chooses layout, block order, content bindings, allowed actions and theme by stable IDs. Keep user choices separate from defaults. A template must never supply arbitrary markup, executable strings or a second stylesheet.

## 6. Connect behavior without rebuilding it

Use a navigation row for destinations, a choice for a preset, and a command for an effect. A selected route has current semantics. A mutually exclusive choice needs a group, checked state, arrow keys and a visible selection. Open short decisions near the trigger. Use a larger inspector for sustained reading or editing.

Keep direct click, keyboard, contextual menu, nearby drag, direct drop and assistant invocation on the same action. Pass current eligible targets, stable IDs and disabled reasons. Resolve the actual target again before executing. A hidden button does not authorize or prohibit a server operation. Respect the host's role, policy, confirmation and draft-only settings. Never simulate confirmation or replay a write on reconnect.

For live views, separate last successful data from refresh status. Handle late responses, stale data, partial access and reconnect independently. Preserve focus, filters, scroll and user drafts. See [live panels and nearby choices](gui.md#dashboard-and-nearby-choices).

## 7. When something is missing

1. Stop only the unsupported slice. Show the concrete screen, closest component and version, attempted composition, missing state or behavior, and why a prop or slot cannot express it. Say whether an upgrade would solve it.
2. Prefer a fix to the existing owner, then a compatible variant or slot, then composition. Propose a new primitive only for a distinct reusable responsibility. Get the owner's agreement on a new contract. Keep the product adapter private.
3. For an approved registry change edit `registry/ui`, declare extra dependencies in `registry/items.json` when needed, and use the theme for shared paint. Add a populated specimen, address and catalogue metadata under `web/src/gallery`. For shared host behavior export the typed SDK contract. Include keyboard use, overflow, long data, errors and disabled states.
4. Run `make ui-build`, install changed items into the framework's own page with `node scripts/ui.mjs add <item>`, then `make ui-verify`. Never hand-edit generated files. Use the new contract in an actual first-party consumer. A gallery entry alone cannot establish adoption.
5. Verify the changed interaction in the gallery and in a consuming page. Run focused type, style and behavior checks while iterating. Follow [release instructions](releasing.md) when publishing. Document the import, example, version and migration. Delete the superseded path when the consumer switches.
6. Align Go, npm, the registry ref, lockfiles and bootstrap pins in consumers. Refresh installed files with `npx --no-install surface-ui sync`, run the consumer's generation and installation commands, then `npx --no-install surface-ui verify`. Rebuild embedded assets. Confirm the running version and actual rendering. Never commit temporary registry paths or local dependency links.

## 8. Accept the result

Compare the approved reference, registered example and actual consuming view with the same content, theme, font, pane width, zoom and state. Include desktop, narrow and an intermediate width where the layout changes. Compare header height, text hierarchy, column ratios, rhythm, colors, focus, clipping and scroll ownership. Try real keyboard, pointer, Escape, outside click, miss, retry, stale targets and role restrictions where relevant. Inspect the active stylesheet and the imported implementation. A matching theme hash verifies only the base asset.

For changes that persist, record each direction separately. After adding a flag, reload and observe the flag on the intended record. After removing it, reload and observe the cleared state too. Keep the final visible observation with the action that caused it. A storage read alone leaves the reopened view unverified. For a keyboard transition follow the original control and the next focus target separately. A live focus selector changes identity on Tab.

Report the reference, component map, running revision, before and after links, operations tried, deliberate differences, outstanding gaps and rollback point. Distinguish available, installed, rendered and accepted. A passed build, a mock or a file match alone does not prove the deployed experience. Expand to other pages only after the representative slice is reviewed. If a change fails, restore the previous release and matching assets together, protecting user data and drafts.

### Assign the checks before building

- [ ] Name the outcome the operator can observe, the shared behavior it relies on and the owner of each check. Use a row per action and direction. Mark the required widths and states. Give both roles the same checklist before work starts.
- [ ] **Surface** verifies shared behavior in isolation and in the mounted shell. Include the complete control transitions, independent focus and clipping checks, multiple clients, interrupted writes and [draft ownership](desk-rules.md#draft-ownership) where applicable. Supply the build identity, paths exercised and evidence links.
- [ ] **The module** verifies its real composition, data, ownership and final operator outcomes. Exercise entry from the actual host, keyboard and pointer paths, errors, retry, resize, switching, closing and reopening when applicable. Compare the visible result to the approved reference. Trace an actual action through its registered owner.
- [ ] An unchanged shell can reuse evidence from the selected build for a named shared check. Link it. If evidence is absent, the control was customized, or the composition changes its behavior, exercise that check in the consumer. For example, give Menu and Theme separate rows when testing both. Observe each trigger and its own next Tab. Reaching the document title does not establish either control’s bounds.
- [ ] The reviewer records separate verdicts for the user outcome, framework reuse, rendered quality and reproducibility. Cite the first failing action and owner. An independent replay can diagnose missing proof. It cannot fill in the original handoff. Keep the original verdict and any later correction separate.

### Replay checklist for interactive changes

A tick means the check ran. Record **pass**, **fail**, **blocked** or **not applicable** beside each check, with evidence or a reason. Keep the first failed observation and any successful rerun. A failed or unverified requirement stays open.

- [ ] Before editing, name the operator's job, accepted reference and selected release. Inspect the mounted host and its contribution API first. Name the component, theme and behavior owners for each region. Justify any new window or shared behavior.
- [ ] State the working directory, build command, browser executable, disposable profile and data reset. Resolve absolute evidence paths before changing directories. Stop on a failed fixture command. Check the visible state before naming a screenshot.
- [ ] Enter from a naturally reachable control. Tab to the action and press Enter. Record the selected object, active element, visible focus and destination of the next Tab after rejection, recovery and success. A selected row can remain highlighted after focus has left the window. Avoid scripted focus or clicks in this keyboard pass.
- [ ] In a [list and detail view](parts.md), close the desktop list and filter from the header. Verify the visible match or empty state and follow Tab. In a separate run with the closed preference, focus an unselected row on narrow, widen and Tab to its neighbor. Return to detail on narrow and widen again. Verify the saved preference.
- [ ] Resize both ways with focus on the toggle, divider, Back and detail. Record focus and the next Tab. Inspect all four edges of the focus ring inside the real window. Check that long titles and failed action labels leave the source readable with the registered typography. Put spacing on the container.
- [ ] Tab through the desk menu and theme picker into the view. Check that each hint disappears on blur. An IconButton owns its tooltip. Avoid adding another around its trigger.
- [ ] Save and immediately go Back while the confirmation is visible. Check that the restored row and its neighbors stay readable through Tab and Shift+Tab, including at narrow widths. Inspect the full desk with overlays visible.
- [ ] In a dashboard, select a metric with a long next step. Focus its inspector action. Keep a short pane height while crossing the layout breakpoint in both directions. Then change height alone. Do it again on a focused retry. Before scrolling or pressing anything, inspect all four edges against the **scroll pane**, not just the viewport. Record the actual next Tab destination after each change.
- [ ] For each write outcome, leave the module for another open window while the request is in flight. Return after it settles. A rejection must expose the reason and a deliberate retry on the original record. Success must reflect the saved result. Check closing and reopening separately. See [window lifetime](parts.md#window-lifetime).
- [ ] Delay a write, open another record and focus its action. Check during the notification that both the action and focus ring remain visible and usable. Repeat with rejection and success in separate fixtures. Exercise pointer behavior separately.
- [ ] Compare the rendered reference and consumer under the conditions above. Trace a visible control and its effect through the installed implementation. Record layout differences and their reasons.
Use a row per transition in the evidence. Include failure, retry, success, each resize direction and leaving and returning. A screenshot after tabbing back cannot show what was visible before that key.

| Trigger and real keys | Selected object | Active control | Visible edges and pane | Next Tab observed | Evidence or gap |
|---|---|---|---|---|---|
| | | | | | |

- [ ] For independent review, write down expected behavior and owners from the brief and reference before reading the builder's conclusions. Replay on a clean copy. Report operator behavior, framework reuse, visual quality and reproducibility separately. Include the first obstacle and a concrete improvement to the instructions.

When exercising a dashboard, scroll the inspector into view before switching modules. Return after a failed save and check the reading position as well as the selected object and error. Try the same trip in an unchanged starter window. Tab through Float and Close on a wide, single-window desk and inspect the whole focus border against the canvas edge.
