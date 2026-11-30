// The reference regression set: references as agents and people really write them, including
// the ones that failed in use, and what Cite must make of each. Detection is checked here; what
// the server answers for each (found, not found, unavailable and why) is checked beside the
// resolvers (modules/files/cite_test.go, core/internal/kernel/forge_refs_test.go).
//
// Names, hosts and paths are placeholders: this repository is public.
//
// A case marked `todo` is a known gap with the slice that closes it. When a slice lands, its
// cases lose the mark and must pass.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createDefaultRefRegistry, detectRefs } from "./index.ts"

interface Case {
  /** What the case is, and where it came from when it is a failure seen in use. */
  name: string
  text: string
  /** Every reference detected, in order, as [kind, canonical]. */
  want: [string, string][]
  /** Known gap: the slice that closes it. */
  todo?: string
}

const CASES: Case[] = [
  // Seen in use: a work file under the shared storage root. Detected; the server then says it is
  // outside every Files place (unavailable: outside), not that it is missing.
  {
    name: "absolute path under a storage root",
    text: "Plan is in /data/example/work/designer/work-list.md.",
    want: [["path", "/data/example/work/designer/work-list.md"]],
  },
  {
    name: "home path with a line",
    text: "see ~/src/app/main.go:42",
    want: [["path", "~/src/app/main.go"]],
  },
  {
    name: "a path on a remote Files place",
    text: "remote:box/src/a.go",
    want: [["path", "remote:box/src/a.go"]],
  },
  {
    name: "relative repo path is its own kind",
    text: "edit web/src/cite/ui.tsx",
    want: [["path.relative", "web/src/cite/ui.tsx"]],
  },
  // Seen in use: GitLab and Gitea links were detected but answered "not found". They are
  // detected as forge refs and the server answers unsupported (open it on its site).
  {
    name: "GitLab merge request link",
    text: "https://gitlab.com/example-org/app/-/merge_requests/7",
    want: [["forge.pr", "gitlab:example-org/app#7"]],
  },
  {
    name: "Gitea commit link",
    text: "https://codeberg.org/example-org/app/commit/abcdef1234",
    want: [["forge.commit", "gitea:example-org/app@abcdef1234"]],
  },
  {
    name: "GitHub pull request, fully qualified",
    text: "example-org/app#41",
    want: [["forge.pr", "github:example-org/app#41"]],
  },
  // Seen in use: bare name#N was read under one hard-coded organisation, so a repository of
  // another organisation got the wrong owner. Without the setting nothing is assumed.
  {
    name: "bare name#N without configured shortcuts",
    text: "fixed in app#41",
    want: [],
  },
  // Seen in use: a machine-qualified path produced no reference at all.
  {
    name: "machine-qualified absolute path",
    text: "worker-2:/data/example/report.md",
    want: [["path", "worker-2:/data/example/report.md"]],
    todo: "slice 2: the file reference contract",
  },
  {
    name: "path with spaces in backticks",
    text: "`/data/example/My Report.md`",
    want: [["path", "/data/example/My Report.md"]],
    todo: "slice 2: the file reference contract",
  },
  {
    name: "path with Unicode",
    text: "/data/example/résumé-ü.md",
    want: [["path", "/data/example/résumé-ü.md"]],
    todo: "slice 2: the file reference contract",
  },
  {
    name: "two machines, the same path, stay distinct",
    text: "worker-1:/data/x.md and worker-2:/data/x.md",
    want: [
      ["path", "worker-1:/data/x.md"],
      ["path", "worker-2:/data/x.md"],
    ],
    todo: "slice 2: the file reference contract",
  },
]

describe("reference regression set", () => {
  const reg = createDefaultRefRegistry()
  for (const c of CASES) {
    it(c.name, { todo: c.todo }, () => {
      assert.deepStrictEqual(
        detectRefs(c.text, reg).map((r) => [r.kind, r.canonical]),
        c.want,
      )
    })
  }
})
