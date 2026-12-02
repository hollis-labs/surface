# Collection model calls exercised by the harness

This preserves the optional-module half of the pre-extraction Surface check against the
collection selected by `examples/go.mod`. The collection owns implementation and future
exception review. Core's rules and scanner remain in `docs/model-calls.md` and
`scripts/model-calls-check.mjs`; the harness uses that scanner without a policy fork.

Workbench's `Runner.gw` accessor serves Nanite eval runs, a single-completion rubric judge,
and single-completion edit proposals. Judge and proposals meter usage and reserve an
estimated cost against the run budget. They must not grow an independent tool/agent loop.
`proposals.go` does not itself match either scanned pattern; the accessor is in `runner.go`.
The existing exception is transferred here unchanged, not a new model-call authorization.

```model-call-allowlist
modules/workbench/runner.go
```

Run through `make integration-test`. A new unlisted call or a stale allowance fails.
