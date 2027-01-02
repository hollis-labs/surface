# Requests contributions

A module can contribute requests through `ModuleWeb.requestSources`. The page installs only
sources whose module is both compiled into the page and selected in the server manifest. Without
contributions, Requests loads core cards only. There is no fallback that probes optional endpoints
before the manifest is known, and no process-global source registration to leak across page mounts.

A `RequestSourceDefinition` declares its local `id`, error-display `name`, supported `categories`,
`changeTopics`, and a `create(context)` factory. The public types are exported from
`@hollis-labs/surface-page/sdk`. The host qualifies source identity as `<module>:<source>` and binds
`context.api` to that module, irrespective of the window hosting Requests. `ModuleAPI.get` accepts
an optional `{ signal }`; sources must forward the load signal and reject aborted loads.

Each Requests window creates its own session. A session returns normalized `RequestItem`s from
`load(signal)` and supplies a `Renderer`, optional `Controls`, and optional `Expanded` component.
Items have stable source-qualified IDs, attribution (`agent`), category, risk, original domain
`status`, queue interpretation (`done`, `held`), optional reference metadata, and actions. Keep
original domain data in `data` for the module renderer. `status` must not be collapsed into `done`:
for example, Align preserves approved, changes_requested, and parked as distinct outcomes.
Use an unambiguous source prefix for item IDs. The existing `proposal:<id>`,
`seat:<conversation>:<approval>`, and `card:<id>` IDs remain unchanged for links and held state.

Action promises reject on failure. Core owns pending state, failure feedback, and refresh after
success. Renderer-specific controls use `props.run(action)` and clear drafts only when it resolves
true. A source opts into confirmed bulk approval by naming `bulkAction`; core still excludes held,
high/critical-risk, dangerous, and protected card requests. Cards continue to use `CardView`, which
owns their validation, answers, and risk confirmation. This seam does not authorize or relax any
server-side approval policy.

`expanded` metadata names the title, icon, and optional pop-out target. Core draws Back/Close and
pop-out navigation, then passes the owning API, desk, window, and item to `Expanded`. A source's
optional `select(args)` handles legacy incoming window arguments. `agentTarget` supplies grouped
agent navigation only while its source is installed.

Successful loads are rendered independently. A failed source keeps its last successful snapshot;
other sources remain usable, and Retry refreshes the batch. Events arriving during a load schedule
a subsequent snapshot, so an answer cannot be hidden by an older in-flight response. Loading has
an eight-second cancellation deadline. Unmount aborts transport, unsubscribes event/connection
listeners, calls subscription cleanup, and disposes session-local state. A module must also avoid
publishing stale asynchronous results after disposal.

Use Surface change topics for refresh. The optional `subscribe(refresh)` hook exists for a source
whose upstream transport supplies another subscription. Chat's existing host approvals adapter
retains its visible-page 3.5-second refresh cadence there: that upstream pending endpoint currently
has no aggregate Surface approval event. The timer is module-owned and disposed with the queue;
core no longer polls all sources. Replacing that existing upstream polling with a host event is a
separate transport change, not a reason to make chat a shell prerequisite.

The concrete implementations are:

- `modules/align/web/request-model.ts`: proposal loading, status mapping, decisions and notes.
- `modules/align/web/requests.tsx`: proposal preview and note controls.
- `modules/chat/web/request-model.ts`: seat approvals, live seat-name settings, standing scope,
  and window-local answer retention. A successful answer remains done even while the upstream
  pending list drains. Per-item answer errors remain failures and can be retried.
- `modules/chat/web/requests.tsx`: seat approval rendering and the existing upstream refresh adapter.

The full board adapter, `modules/align/web/request-board.tsx`, imports the module-local
`AlignWorkbench` and its `align-contract` normalizer. The preview shares that normalizer. Align
owns the workbench, Drop Pad and proposal renderer; core owns the generic Requests queue and
binds each selected source to its owning module API. No request-specific preview or decision
logic remains in core. Module extraction and publication remain separate from app migration.

Run `node --test web/src/desk/request-*.test.ts` for source and loader behavior, `npm test` for the
page suite, and `node examples/run.mjs browser requests-boundary.mjs` for isolated browser checks at 1280 and 390
pixels. The browser fixture intercepts transport with synthetic responses and uses a disposable browser
profile. It starts no app or dev server and does not modify a live app. Pass `--out <directory>` to retain
screenshots. The module Go tests remain under `modules/align` and `modules/chat`.

### Keyboard recovery

For a revisioned source, quietly change the fixture revision while its old detail is visible.
A normal change event would refresh the detail before the decision and miss the conflict.
Tab to the decision and press Enter. Reject the stale write without emitting a success event.
If focus stayed with that action, Requests focuses Retry. Enter there reloads data only.
Verify the same request and new revision, then Tab through the refreshed detail. A second
decision requires an explicit action. After success check focus on the remaining work.
Also move focus away during a delayed rejection and verify that the host respects that move.
Repeat in both pane sizes. The host owns recovery even when the module supplies the button.
