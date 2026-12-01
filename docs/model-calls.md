# Model calls

Every model call in a Surface app goes through Nanite: the embedded agent, its turns and its tools. A call made any other way is an exception, and every exception is listed here.

## Exceptions

| File | Call | Why allowed | Status | Owner |
|---|---|---|---|---|
| `core/internal/agent/trace.go` | `decide.NewJEVClient`, and the embeddings client beside it | A single-shot utility call (classifier decide, embeddings) with no turns, tools or approvals. It stays on libs `core/util/classify` through the gateway. | permanent | Surface Lead |
| `modules/workbench/proposals.go` | A direct completion through `Runner.gw` | Proposals use the model of the agent under test, a USD cap and a token budget, and record the tokens used. `Agent.Complete` has no model override and returns no usage. | pending a Nanite completion API (option A) | Surface Lead |
| `modules/workbench/runner.go` | `Agent().Gateway(` | Eval runs build a gateway provider for the agent under test. | pending a Nanite completion API (option A) | Surface Lead |
| exo `modules/exo/providers_part.go` (hollis-labs/exo) | The provider test, through nanite `agent/providers.NewNamed` | It tests one named provider spec and model. This check does not scan the exo repo, so the entry is here only. | pending a Nanite completion API (option A) | Exo Lead |

Option A is a proposed Nanite call that takes a model or provider and returns usage. It is not decided or built; the Nanite Lead owns it. When it exists, the three pending rows move onto it and their entries are removed.

**Tether attach** is a separate exception: with `tether.url` set, the embedded runner is not opened and the panel is proxied to a CLI seat. It matches neither pattern, so it needs no entry below.

## The check

`node scripts/model-calls-check.mjs` (run by CI, and by `npm run test:model-calls`) searches every non-test Go file (`*.go` except `*_test.go`; `vendor`, `node_modules`, `.git` and `testdata` are skipped) for the literal patterns `decide.NewJEVClient` and `Agent().Gateway(`. It fails, naming `file:line`, when:

- a match is in a file that is not in the allowlist, or
- an allowlisted file no longer has a match (a stale entry).

The allowlist is the block below. The script reads it from this file, so the doc and the check cannot drift. It lists files the patterns match; `proposals.go` and the exo file do not match, so they appear only in the table.

```model-call-allowlist
core/internal/agent/trace.go
modules/workbench/runner.go
```

To add an exception: put the file in the table (file, call, why, status, owner) and in the block. To remove one, because the call moved onto Nanite: delete both. The check fails until the block and the code agree.
