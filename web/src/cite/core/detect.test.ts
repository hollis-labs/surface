// Core protocol and synthetic priority checks require no optional module scanners.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { artifactLabel, createDefaultRefRegistry, createRefRegistry, detectRefs, parseMachines } from "./index.ts"
import type { RefKind } from "./types.ts"

const reg = createDefaultRefRegistry()
const refs = (text: string) => detectRefs(text, reg).map((r) => [r.kind, r.canonical])
const raws = (text: string) => detectRefs(text, reg).map((r) => r.raw)
const eq = assert.deepStrictEqual

describe("urls", () => {
  it("drops trailing punctuation and unbalanced closers", () => {
    eq(raws("see https://example.com/a/b."), ["https://example.com/a/b"])
    eq(raws("(https://example.com/a)"), ["https://example.com/a"])
    eq(raws("[docs](https://example.com/a_(b))"), ["https://example.com/a_(b)"])
    eq(raws("**https://example.com/x**"), ["https://example.com/x"])
    eq(raws("go to <https://example.com/x>, now"), ["https://example.com/x"])
  })
  it("keeps query and fragment", () => {
    eq(raws("https://example.com/a?b=1&c=2#top"), ["https://example.com/a?b=1&c=2#top"])
  })
  it("accepts localhost, ignores hostless schemes", () => {
    eq(raws("http://localhost:5178/x"), ["http://localhost:5178/x"])
    eq(refs("https://nohost http://"), [])
  })
  it("beats inner kinds: ids and paths inside a URL are not separate refs", () => {
    eq(refs("https://torque.example.com/tasks/CW-20261016-0101 and https://github.com/o/r/blob/main/src/a.ts"), [
      ["url", "https://torque.example.com/tasks/CW-20261016-0101"],
      ["url", "https://github.com/o/r/blob/main/src/a.ts"],
    ])
  })
})

describe("artifacts", () => {
  it("reads nothing as an artifact until the service is configured", () => {
    eq(refs("artifact:seat/a/2026-11-30-b https://myapp.previews.example/"), [
      ["url", "https://myapp.previews.example/"],
    ])
  })
  it("keeps the page cited on a live preview: chip, open and id", () => {
    const r = createDefaultRefRegistry({
      artifacts: () => ({ url: "https://artifacts.example", previewDomain: "previews.example" }),
    })
    const kind = r.get("artifact.preview")
    assert.ok(kind)
    const hits = detectRefs(
      "https://myapp.previews.example/folio/?a=1#b, https://myapp.previews.example/ and https://myapp.previews.example/docs/x.html",
      r,
    )
    eq(
      hits.map((h) => [h.kind, h.canonical]),
      [
        ["artifact.preview", "myapp/folio/?a=1#b"],
        ["artifact.preview", "myapp"],
        ["artifact.preview", "myapp/docs/x.html"],
      ],
    )
    const ref = (h: (typeof hits)[number]) => ({ kind: h.kind, canonical: h.canonical, meta: h.meta })
    eq(
      hits.map((h) => kind.open?.(ref(h))),
      [
        { type: "external", href: "https://myapp.previews.example/folio/?a=1#b" },
        { type: "external", href: "https://myapp.previews.example/" },
        { type: "external", href: "https://myapp.previews.example/docs/x.html" },
      ],
    )
    eq(
      hits.map((h) => kind.chipLabel?.(ref(h))),
      ["myapp.previews.example/folio/", "myapp.previews.example", "myapp.previews.example/docs/x.html"],
    )
    // Query or fragment alone on the root are kept too.
    eq(detectRefs("https://myapp.previews.example/?x=1", r)[0].canonical, "myapp/?x=1")
  })
  it("labels an artifact by its file, or its slug without the date", () => {
    eq(
      [
        "seat/designer/2026-11-30-weekly-report",
        "seat/designer/2026-11-30-weekly-report/v3/docs/index.md",
        "https://artifacts.example/a/project/app/2026-11-30-site/latest/",
        "https://artifacts.example/fs/work/list.md",
      ].map(artifactLabel),
      ["weekly-report", "index.md", "site", "list.md"],
    )
  })
})

describe("paths", () => {
  it("names the machine and the cited lines in the chip, and keeps them in meta", () => {
    const machines = parseMachines("worker-2=w2", "laptop")
    const r = createDefaultRefRegistry({ machines: () => machines })
    const [a, b, c] = detectRefs("w2:/data/a.md:10-20 /data/b.md:7:3 worker-2:/data/c.md", r)
    eq([a.canonical, a.meta], ["worker-2:/data/a.md#L10-20", { style: "machine", line: 10, end: 20 }])
    eq([b.canonical, b.meta], ["/data/b.md#L7", { style: "absolute", line: 7, col: 3 }])
    const kind = r.get("path")
    eq(
      [a, b, c].map((x) => kind?.chipLabel?.(x, x.raw)),
      ["worker-2:a.md:10-20", "b.md:7", "worker-2:c.md"],
    )
  })
  it("detects absolute, home and repo-relative paths with line numbers", () => {
    eq(refs("/srv/agentcow/worktrees/x and ~/dev/hollis-labs and apps/gui/src/main.tsx:42:7"), [
      ["path", "/srv/agentcow/worktrees/x"],
      ["path", "~/dev/hollis-labs"],
      ["path.relative", "apps/gui/src/main.tsx"],
    ])
    assert.equal(detectRefs("at src/a/b.ts:42:7", reg)[0].meta?.line, 42)
    assert.equal(detectRefs("at src/a/b.ts:42:7", reg)[0].meta?.col, 7)
  })
  it("detects dotted relatives and trailing-slash dirs", () => {
    eq(refs("../x/y.go ./cmd/server/ and docs/"), [
      ["path.relative", "../x/y.go"],
      ["path.relative", "./cmd/server"],
    ])
  })
  it("detects a path on a remote place", () => {
    eq(refs("see remote:box-dev/src/app/main.go:12."), [["path", "remote:box-dev/src/app/main.go#L12"]])
  })
  it("drops trailing punctuation", () => {
    eq(raws("edit src/lib/api.ts, then (src/lib/types.ts)."), ["src/lib/api.ts", "src/lib/types.ts"])
  })
  it("rejects prose that merely contains slashes", () => {
    eq(refs("and/or either/or 10/16/2026 TCP/IP w/o 24/7 Q3/Q4 v1.2/3"), [])
    eq(refs("/api/planner/torque-titles /operations"), [])
  })
  it("rejects bare domains and versions", () => {
    eq(refs("github.com/hollis-labs/torque example.com/a/b.go 1.2.3/4.5"), [])
  })
  it("a task id inside a file name stays part of the path", () => {
    eq(refs("docs/CW-20261016-0101.md"), [["path.relative", "docs/CW-20261016-0101.md"]])
  })
})

describe("overlaps and priority", () => {
  const kind = (id: string, priority: number, word: string): RefKind => ({
    id,
    label: id,
    icon: "x",
    priority,
    scan: (t) => {
      const out = []
      let i = t.indexOf(word)
      while (i !== -1) {
        out.push({ start: i, end: i + word.length, canonical: word })
        i = t.indexOf(word, i + 1)
      }
      return out
    },
    open: () => ({ type: "none" }),
  })
  it("higher priority wins a contested span", () => {
    const r = createRefRegistry()
    r.register(kind("a.low", 1, "foo bar"))
    r.register(kind("a.high", 5, "bar baz"))
    eq(
      detectRefs("foo bar baz", r).map((x) => x.kind),
      ["a.high"],
    )
  })
  it("equal priority prefers the longer match", () => {
    const r = createRefRegistry()
    r.register(kind("a.short", 1, "bar"))
    r.register(kind("a.long", 1, "foo bar"))
    eq(
      detectRefs("foo bar", r).map((x) => x.kind),
      ["a.long"],
    )
  })
  it("keeps adjacent non-overlapping matches", () => {
    const r = createRefRegistry()
    r.register(kind("a.x", 1, "ab"))
    assert.equal(detectRefs("abab", r).length, 2)
  })
})
