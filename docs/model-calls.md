# Model calls

An agent loop (turns, tools, memory or approvals) runs in Nanite. A single-shot model call with none of those may call the gateway directly through libs llm provider contracts. It must record usage and respect a cost cap where it can spend, and it must be listed here with its reason. If a listed call gains tools, memory or a loop, it moves to Nanite.

## Exceptions

| File | Call | Why allowed | Status | Usage and cap today | Owner |
|---|---|---|---|---|---|
| `core/internal/agent/trace.go` | `decide.NewJEVClient` (line 119), and the embeddings clients beside it | The classifier's async tier: one decide or embed request, no turns or tools. It stays on libs `core/util/classify` through the gateway. | permanent | Neither: no usage record and no cap in trace.go. See follow-ups. | Surface Lead |
| manifold-modules `modules/workbench/runner.go` | The eval judge: `rubric(ctx, judge, ...)` (line 748) | One completion that grades an answer against a rubric. | exception (single-shot) | Both. Calls go through `budgeted` with the run's token meter (line 708; `provider.go:291`). Each call is held back from the dollar cap `Caps.MaxUSD` (lines 742-747), and the estimate is added to `Run.SpentUSD` (line 781). Both are estimates, not the gateway's own usage. | Surface Lead |
| manifold-modules `modules/workbench/proposals.go` | A proposal request (lines 229-241), through `Runner.gw` | One completion that writes edit proposals. | exception (single-shot) | Both. A worst-case cost over `Caps.MaxUSD` is refused (lines 230-233); a token meter (line 235) wraps the call; `Proposal.Tokens` records the use (line 247). The usage is an estimate, because `Complete` reports none (`provider.go:301`). | Surface Lead |
| exo `modules/exo/providers_part.go` (hollis-labs/exo) | The provider test, through nanite `agent/providers.NewNamed` | It tests one named provider spec and model. This check does not scan the exo repo, so the entry is here only. | exception (single-shot) | Not checked from this repo. It spends at most 16 tokens; whether it records them is a follow-up. | Exo Lead |

Not exceptions: Workbench eval runs. The agent under test runs inside nanite/evals with a budgeted gateway provider handed in (`runner.go:678-691`).

Workbench now belongs to manifold-modules. The development harness preserves its call-site check in [examples/model-calls.md](../examples/model-calls.md). In that collection, `runner.go` belongs on the allowlist because it contains `Agent().Gateway(`, in `Runner.gw` (line 400). `Runner.gw` is the gateway accessor for three uses: the eval runs (which hand a budgeted provider to nanite/evals), the judge and the proposals. That is why `proposals.go` has no allowlist entry: it does not contain either pattern.

**Tether attach** is a separate exception: with `tether.url` set, the embedded runner is not opened and the panel is proxied to a CLI seat. It matches neither pattern, so it needs no entry below.

### Follow-ups (not done here)
- The classifier calls record no usage and have no cap. Add a counter and a ceiling, or record why the volume is bounded.
- Usage in the judge and the proposals is estimated from the input and answer length. Taking the gateway's own usage would need a provider that reports it.
- Exo's provider test: check that it records its tokens (at most 16) and name the check in the exo repo.

## The check

`node scripts/model-calls-check.mjs` (run by CI, and by `npm run test:model-calls`) searches every non-test Go file (`*.go` except `*_test.go`; `vendor`, `node_modules`, `.git` and `testdata` are skipped) for the literal patterns `decide.NewJEVClient` and `Agent().Gateway(`. It fails, naming `file:line`, when:

- a match is in a file that is not in the allowlist, or
- an allowlisted file no longer has a match (a stale entry).

The allowlist is the block below. The script reads it from this file, so the doc and the check cannot drift. It lists files the patterns match; `proposals.go` and the exo file do not match a pattern, so they appear only in the table.

```model-call-allowlist
core/internal/agent/trace.go
```

To add an exception: put the file in the table (file, call, why, status, owner) and in the block. To remove one, because the call moved onto Nanite: delete both. The check fails until the block and the code agree.
