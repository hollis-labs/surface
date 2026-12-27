// The reference regression set: references as agents and people really write them, including
// the ones that failed in use, and what Cite must make of each. Detection is checked here; what
// the server answers for each (found, not found, unavailable and why) is checked beside the
// resolvers (modules/files/cite_test.go, core/internal/kernel/forge_refs_test.go).
//
// Names, hosts and paths are placeholders: this repository is public.
//
// A case marked `todo` is a known gap with the slice that closes it. When a slice lands, its
// cases lose the mark and must pass. Machine names are read with MACHINES below.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { CITE_ATTR, createRemarkCite } from "../../../../../web/src/cite/remark.ts"
import { createDefaultRefRegistry, detectRefs, parseMachines } from "../test-support/registry.ts"

/** The machine settings every case is read with (the Cite config file's machines, surface.this_machine). */
const MACHINES = parseMachines("store=st, worker-1, worker-2=w2, laptop", "laptop")
/** The artifacts service every case is read with (the Cite config file's artifacts_url and preview_domain). */
const ARTIFACTS = { url: "https://artifacts.example", previewDomain: "previews.example" }

interface Case {
  /** What the case is, and where it came from when it is a failure seen in use. */
  name: string
  text: string
  /** Every reference detected, in order, as [kind, canonical]. */
  want: [string, string][]
  /** Known gap: the slice that closes it. */
  todo?: string
  /** Read as Markdown (as chat and notes are), not as plain text. */
  markdown?: boolean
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
    want: [["path", "~/src/app/main.go#L42"]],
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
  },
  {
    name: "an alias is read as its machine",
    text: "see w2:/data/example/report.md.",
    want: [["path", "worker-2:/data/example/report.md"]],
  },
  {
    name: "a machine path with a line range",
    text: "store:/data/src/main.go:10-20",
    want: [["path", "store:/data/src/main.go#L10-20"]],
  },
  {
    name: "an unknown machine is detected as written, never as local",
    text: "worker-9:/data/example/report.md",
    want: [["path", "worker-9:/data/example/report.md"]],
  },
  {
    name: "a one-letter drive is not a machine",
    text: "C:/Work/x/file.txt",
    want: [],
  },
  {
    name: "prose with a colon and a slash is not a machine path",
    text: "Note:/x and ratio 3:/4",
    want: [],
  },
  {
    name: "path with spaces in backticks",
    text: "Open `/data/example/My Report.md` now.",
    want: [["path", "/data/example/My Report.md"]],
    markdown: true,
  },
  {
    name: "machine path with spaces in backticks",
    text: "Open `worker-2:/data/example/My Report.md:12` now.",
    want: [["path", "worker-2:/data/example/My Report.md#L12"]],
    markdown: true,
  },
  {
    name: "a plain path in backticks stays code",
    text: "Run `/data/example/run.sh` now.",
    want: [],
    markdown: true,
  },
  // Artifacts: the service's own links and ids, and live previews, instead of local addresses.
  {
    name: "an artifact URL is an artifact, not a link",
    text: "Published: https://artifacts.example/a/seat/designer/2026-11-30-report/v2/index.md.",
    want: [["artifact", "https://artifacts.example/a/seat/designer/2026-11-30-report/v2/index.md"]],
  },
  {
    name: "a storage file URL is an artifact",
    text: "https://artifacts.example/fs/work/designer/list.md",
    want: [["artifact", "https://artifacts.example/fs/work/designer/list.md"]],
  },
  {
    name: "an artifact id",
    text: "see artifact:seat/designer/2026-11-30-report/latest/index.md and artifact:shared/2026-11-30-notes",
    want: [
      ["artifact", "seat/designer/2026-11-30-report/latest/index.md"],
      ["artifact", "shared/2026-11-30-notes"],
    ],
  },
  {
    name: "a live preview address",
    text: "Try https://myapp.previews.example/ now",
    want: [["artifact.preview", "myapp"]],
  },
  {
    name: "another site's /a/ URL is a link",
    text: "https://elsewhere.example/a/seat/x/2026-11-30-y",
    want: [["url", "https://elsewhere.example/a/seat/x/2026-11-30-y"]],
  },
  {
    name: "path with Unicode",
    text: "/data/example/résumé-ü.md",
    want: [["path", "/data/example/résumé-ü.md"]],
  },
  {
    name: "two machines, the same path, stay distinct",
    text: "worker-1:/data/x.md and worker-2:/data/x.md",
    want: [
      ["path", "worker-1:/data/x.md"],
      ["path", "worker-2:/data/x.md"],
    ],
  },
]

/** The references Markdown rendering makes, as [kind, canonical]. */
function markdownRefs(md: string, reg: ReturnType<typeof createDefaultRefRegistry>): [string, string][] {
  const found: [string, string][] = []
  renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: [remarkGfm, createRemarkCite(reg, { machines: () => MACHINES })],
        components: {
          cite: ((p: Record<string, unknown>) => {
            found.push([String(p[CITE_ATTR.kind]), String(p[CITE_ATTR.id])])
            return null
          }) as unknown as "cite",
        },
      },
      md,
    ),
  )
  return found
}

describe("reference regression set", () => {
  const reg = createDefaultRefRegistry({ machines: () => MACHINES, artifacts: () => ARTIFACTS })
  for (const c of CASES) {
    it(c.name, { todo: c.todo }, () => {
      const got = c.markdown ? markdownRefs(c.text, reg) : detectRefs(c.text, reg).map((r) => [r.kind, r.canonical])
      assert.deepStrictEqual(got, c.want)
    })
  }
})
