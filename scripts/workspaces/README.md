# Personal workspace experiment

Run from the Surface repository with its normal Go and web build dependencies, a local Chrome installation and Playwright available to Node. Set `PLAYWRIGHT_MODULE` to the absolute path of an existing `playwright-core/index.mjs` if it is outside the project. No model account is needed.

```sh
scripts/workspaces/run.sh ../review
```

The script compiles the real Surface page and a temporary app, binds an ephemeral loopback port and creates new owner and member accounts through Substrate. It signs each into a separate 1200 × 760 Chromium context using the identity API. It saves screenshots in the requested output directory, restarts the process with the same data, signs in again in fresh contexts, then stops the process and removes the disposable data. The example uses local HTTP setup for automation. Never expose that setup mode publicly.

## What to look for

* Ember selects Transit log and Dusk. River selects Clinic roster and Midnight. Both use the same named server command and report their own selection. The private draft, focused record and selection survive reload and a cold start.
* Ember advances the phase while River edits. Both still see their own record. Both see the new phase. River’s unsaved addition remains in the focused field. After a restart only the saved text returns. The shared clock is deliberately in memory.
* The runner checks account-scoped desk snapshots, agent context, private module reads, same-reference marks, card lists and direct card reads. Each browser receives its own private event and a separately published clock invalidation.
* Scripted turns exercise the native conversation controller, attachments and durable history. Direct reads of the other account’s conversation fail. Signed-out requests and a service credential cannot select a personal desk.

## How it works

Set `app.Config.PersonalModules` with an explicit module list and identity enabled. The existing gate verifies the principal. The new pool selects a kernel by immutable account ID, with separate stores under the application’s workspaces directory. Each account gets fresh module instances, its own event bus, command bindings, settings, layouts, chat history and agent context. Each kernel keeps its existing single desk row. The module factory explicitly shares the clock and only its invalidation. A nil factory preserves normal single-app assembly.

## Limits before broader use

* One long-lived kernel starts per account. Startup is serialized. There is no eviction, quota, migration of an existing owner desk, generated configuration or aggregate readiness endpoint. Use the host health endpoint for this example.
* Separate browser profiles are essential here. The page has origin-wide caches including `surface.agent.draft` in `web/src/agent/AgentPanel.tsx`. Account switching in the same browser profile and immediate stream closure on logout or role revocation remain unproved.
* Each kernel still treats its local agent as owner. The example explicitly uses the scripted runner. Real agents, provider configuration, OS files, subprocesses and module globals can carry authority across kernels. Audit and restrict those resources before hosting untrusted people. A fresh module instance does not sandbox its implementation.
* No machine-to-account mapping is implemented. CLI operator keys, API keys, scoped chat grants and unauthenticated module routes have no personal target. The pool receives neither a shared identity key service nor a process telemetry controller.
* The clock is shared by every signed-in participant in the example. A real application must authorize shared reads, writes and event recipients using its own domain rules.
