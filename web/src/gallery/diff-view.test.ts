import assert from "node:assert/strict"
import test from "node:test"
import { type DiffFile, diffFileRows, diffFileStats, parseUnifiedDiff } from "../components/ui/diff-view.data.ts"

const GIT = `commit 1234567
Author: someone

    A message that is not part of any file.

diff --git a/src/app.ts b/src/app.ts
index 1111111..2222222 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,4 +1,5 @@ export function app() {
 import { a } from "a"
-import { b } from "b"
+import { b, c } from "b"
+import { d } from "d"

 const x = 1
@@ -20,3 +21,3 @@ function tail() {
 one
--- not a header, a removed line
+++ not a header, an added line
diff --git a/docs/new.md b/docs/new.md
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/docs/new.md
@@ -0,0 +1,2 @@
+# New
+text
diff --git a/old.txt b/old.txt
deleted file mode 100644
index 4444444..0000000
--- a/old.txt
+++ /dev/null
@@ -1,2 +0,0 @@
-gone
-too
\\ No newline at end of file
diff --git a/lib/before.go b/lib/after.go
similarity index 100%
rename from lib/before.go
rename to lib/after.go
diff --git a/img/logo.png b/img/logo.png
index 5555555..6666666 100644
Binary files a/img/logo.png and b/img/logo.png differ
diff --git a/pkg/a.go b/pkg/b.go
similarity index 90%
rename from pkg/a.go
rename to pkg/b.go
index 7777777..8888888 100644
--- a/pkg/a.go
+++ b/pkg/b.go
@@ -3 +3 @@
-package a
+package b
`

test("parses a git diff into files with their status, paths and hunks", () => {
  const files = parseUnifiedDiff(GIT)
  assert.deepEqual(
    files.map((f) => [f.status, f.oldPath ?? null, f.path, f.hunks.length, f.binary ?? false]),
    [
      ["modified", null, "src/app.ts", 2, false],
      ["added", null, "docs/new.md", 1, false],
      ["removed", null, "old.txt", 1, false],
      ["moved", "lib/before.go", "lib/after.go", 0, false],
      ["modified", null, "img/logo.png", 0, true],
      ["moved", "pkg/a.go", "pkg/b.go", 1, false],
    ],
  )
})

test("numbers each line on its sides and reads a hunk by its header's counts", () => {
  const [app] = parseUnifiedDiff(GIT)
  assert.deepEqual(app.hunks[0], {
    oldStart: 1,
    oldLines: 4,
    newStart: 1,
    newLines: 5,
    lines: [
      { op: "context", text: 'import { a } from "a"', oldLine: 1, newLine: 1 },
      { op: "remove", text: 'import { b } from "b"', oldLine: 2 },
      { op: "add", text: 'import { b, c } from "b"', newLine: 2 },
      { op: "add", text: 'import { d } from "d"', newLine: 3 },
      { op: "context", text: "", oldLine: 3, newLine: 4 },
      { op: "context", text: "const x = 1", oldLine: 4, newLine: 5 },
    ],
  })
  // Lines that look like file headers are lines when the hunk still expects them.
  assert.deepEqual(app.hunks[1].lines, [
    { op: "context", text: "one", oldLine: 20, newLine: 21 },
    { op: "remove", text: "-- not a header, a removed line", oldLine: 21 },
    { op: "add", text: "++ not a header, an added line", newLine: 22 },
  ])
  assert.equal(app.hunks[1].oldLines, 3)
})

test("an added file is all add lines, a removed one all remove lines, and the no-newline marker is skipped", () => {
  const [, added, removed] = parseUnifiedDiff(GIT)
  assert.deepEqual(
    added.hunks[0].lines.map((l) => [l.op, l.text, l.newLine]),
    [
      ["add", "# New", 1],
      ["add", "text", 2],
    ],
  )
  assert.deepEqual(
    removed.hunks[0].lines.map((l) => [l.op, l.text, l.oldLine]),
    [
      ["remove", "gone", 1],
      ["remove", "too", 2],
    ],
  )
})

test("the no-newline marker marks the line before it, inside a hunk and after its last line", () => {
  const removed = parseUnifiedDiff(GIT)[2]
  assert.deepEqual(removed.hunks[0].lines.at(-1), { op: "remove", text: "too", oldLine: 2, noNewline: true })
  assert.equal(removed.hunks[0].lines[0].noNewline, undefined)
  // The old last line had no newline and the new one has: the marker sits between them.
  const [file] = parseUnifiedDiff("--- a/f\n+++ b/f\n@@ -1 +1 @@\n-end\n\\ No newline at end of file\n+end\n")
  assert.deepEqual(file.hunks[0].lines, [
    { op: "remove", text: "end", oldLine: 1, noNewline: true },
    { op: "add", text: "end", newLine: 1 },
  ])
  // It reaches the rows the view draws.
  const rows = diffFileRows(file)
  assert.deepEqual(
    rows.map((r) => (r.kind === "line" ? [r.op, !!r.noNewline] : r.kind)),
    [
      ["remove", true],
      ["add", false],
    ],
  )
})

test("a hunk header without counts means one line", () => {
  const moved = parseUnifiedDiff(GIT)[5]
  assert.deepEqual(moved.hunks[0], {
    oldStart: 3,
    oldLines: 1,
    newStart: 3,
    newLines: 1,
    lines: [
      { op: "remove", text: "package a", oldLine: 3 },
      { op: "add", text: "package b", newLine: 3 },
    ],
  })
})

test("plain diff -u output: timestamps after a tab, several files, CRLF", () => {
  const text = [
    "--- notes/a.txt\t2026-11-30 10:00:00.000000000 +0000",
    "+++ notes/a.txt\t2026-11-30 11:00:00.000000000 +0000",
    "@@ -1,2 +1,2 @@",
    " keep",
    "-old",
    "+new",
    "--- /dev/null\t1970-01-01 00:00:00.000000000 +0000",
    "+++ notes/b.txt\t2026-11-30 11:00:00.000000000 +0000",
    "@@ -0,0 +1 @@",
    "+hello",
    "",
  ].join("\r\n")
  const files = parseUnifiedDiff(text)
  assert.deepEqual(
    files.map((f) => [f.status, f.path, f.hunks[0].lines.map((l) => `${l.op}:${l.text}`)]),
    [
      ["modified", "notes/a.txt", ["context:keep", "remove:old", "add:new"]],
      ["added", "notes/b.txt", ["add:hello"]],
    ],
  )
})

test("binary files, quoted paths, hunks with no header, and nothing at all", () => {
  const binary = parseUnifiedDiff(
    'diff --git a/x.bin "b/caf\\303\\251 x.bin"\nnew file mode 100644\nBinary files /dev/null and "b/caf\\303\\251 x.bin" differ\n',
  )
  assert.deepEqual(binary, [{ path: "café x.bin", status: "added", hunks: [], binary: true }])
  const bare = parseUnifiedDiff("@@ -2,1 +2,1 @@\n-a\n+b\n")
  assert.equal(bare.length, 1)
  assert.equal(bare[0].path, "")
  assert.equal(bare[0].hunks[0].lines.length, 2)
  assert.deepEqual(parseUnifiedDiff(""), [])
  assert.deepEqual(parseUnifiedDiff("not a diff\n"), [])
})

test("a hunk shorter than its header stops at the first line that is not one of its lines", () => {
  const [file] = parseUnifiedDiff(
    "--- a/f\n+++ b/f\n@@ -1,5 +1,5 @@\n a\n-b\n+c\n--- a/g\n+++ b/g\n@@ -1 +1 @@\n-x\n+y\n",
  )
  // The counts win: "--- a/g" and "+++ b/g" are lines of the first hunk while it still expects some,
  // and its header's overcount ends at the next "@@", which starts a second hunk of the same file.
  assert.deepEqual(
    file.hunks[0].lines.map((l) => `${l.op}:${l.text}`),
    ["context:a", "remove:b", "add:c", "remove:-- a/g", "add:++ b/g"],
  )
  assert.equal(file.hunks.length, 2)
})

test("stats count added and removed lines", () => {
  const files = parseUnifiedDiff(GIT)
  assert.deepEqual(diffFileStats(files[0]), { added: 3, removed: 2 })
  assert.deepEqual(diffFileStats(files[3]), { added: 0, removed: 0 })
})

const hunk = (oldStart: number, oldLines: number, newStart: number, newLines: number, ops: string) => ({
  oldStart,
  oldLines,
  newStart,
  newLines,
  lines: [...ops].map((c) => ({ op: c === "+" ? "add" : c === "-" ? "remove" : "context", text: c }) as const),
})

test("rows: gaps before, between and after hunks, numbered from the hunk starts", () => {
  const file: DiffFile = {
    path: "f",
    status: "modified",
    // Lines 1-9 unchanged; hunk at 10-12; 13-29 unchanged (17); hunk at 30-31; then 31 lines to 62.
    hunks: [hunk(10, 3, 10, 3, " -+ "), hunk(30, 2, 30, 3, " + ")],
    oldLineCount: 61,
    newLineCount: 62,
  }
  const rows = diffFileRows(file)
  assert.deepEqual(
    rows.map((r) => (r.kind === "gap" ? `gap ${r.lines}` : `${r.op} ${r.oldLine ?? "_"} ${r.newLine ?? "_"}`)),
    [
      "gap 9",
      "context 10 10",
      "remove 11 _",
      "add _ 11",
      "context 12 12",
      "gap 17",
      "context 30 30",
      "add _ 31",
      "context 31 32",
      "gap 30",
    ],
  )
})

test("rows: no gap where a hunk starts at line 1, none after without a length, and given numbers win", () => {
  const file: DiffFile = {
    path: "f",
    status: "modified",
    hunks: [
      {
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 1,
        lines: [{ op: "context", text: "a", oldLine: 7, newLine: 9 }],
      },
    ],
  }
  assert.deepEqual(diffFileRows(file), [{ kind: "line", op: "context", text: "a", oldLine: 7, newLine: 9 }])
  assert.deepEqual(
    diffFileRows({ ...file, oldLineCount: 2 }).map((r) => r.kind),
    ["line", "gap"],
  )
})

test("rows: an insertion with no old lines and an added file count their gaps from the line they follow", () => {
  // Two lines inserted after old line 5 of a 5-line file: 5 unchanged before, none after.
  const inserted: DiffFile = {
    path: "f",
    status: "modified",
    hunks: [hunk(5, 0, 6, 2, "++")],
    oldLineCount: 5,
    newLineCount: 7,
  }
  assert.deepEqual(
    diffFileRows(inserted).map((r) => (r.kind === "gap" ? `gap ${r.lines}` : `${r.op} ${r.newLine}`)),
    ["gap 5", "add 6", "add 7"],
  )
  const added: DiffFile = { path: "f", status: "added", hunks: [hunk(0, 0, 1, 2, "++")], newLineCount: 2 }
  assert.deepEqual(
    diffFileRows(added).map((r) => r.kind),
    ["line", "line"],
  )
  const removed: DiffFile = { path: "f", status: "removed", hunks: [hunk(1, 2, 0, 0, "--")], oldLineCount: 2 }
  assert.deepEqual(
    diffFileRows(removed).map((r) => (r.kind === "line" ? `${r.op} ${r.oldLine}` : r.kind)),
    ["remove 1", "remove 2"],
  )
})
