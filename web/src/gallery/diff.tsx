/** DiffView: every kind of file change, inline and inside a dialog whose body is the only scroller. */
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { type DiffFile, DiffView, parseUnifiedDiff } from "@/components/ui/diff-view"
import { Section, Specimen } from "./Specimen"

/** A long value with no break in it: it wraps inside its column, never pushing the page sideways. */
const PATTERN = `"^(${"read_file|search_notes|comment_on_line|summarise_change|".repeat(4)}ask_owner)$"`

/** Most of the fixture as an app holding git's text would get it: through parseUnifiedDiff. */
const PARSED = parseUnifiedDiff(`diff --git a/agents/reviewer/agent.yaml b/agents/reviewer/agent.yaml
index 1a2b3c4..5d6e7f8 100644
--- a/agents/reviewer/agent.yaml
+++ b/agents/reviewer/agent.yaml
@@ -4,7 +4,8 @@ name: reviewer
 description: Reads a change and says what to fix before it lands.
 model: default
-max_steps: 12
+max_steps: 20
+max_cost_usd: 2
 tools:
   - read_file
   - search
   - comment
@@ -31,5 +32,5 @@ instructions: |
   Lead with the result.
   Quote the line you mean.
-  Keep it short.
+  Keep it short; name each file you looked at.
   Never approve your own change.
   Ask when the brief is unclear.
diff --git a/agents/reviewer/checks.md b/agents/reviewer/checks.md
new file mode 100644
--- /dev/null
+++ b/agents/reviewer/checks.md
@@ -0,0 +1,4 @@
+# Checks
+
+- The tests pass.
+- The change says what it leaves alone.
diff --git a/agents/reviewer/legacy-prompt.txt b/agents/reviewer/legacy-prompt.txt
deleted file mode 100644
--- a/agents/reviewer/legacy-prompt.txt
+++ /dev/null
@@ -1,3 +0,0 @@
-You are a reviewer.
-Be thorough.
-Reply in Markdown.
diff --git a/agents/reviewer/tools.yaml b/agents/reviewer/tools/allowed.yaml
similarity index 80%
rename from agents/reviewer/tools.yaml
rename to agents/reviewer/tools/allowed.yaml
--- a/agents/reviewer/tools.yaml
+++ b/agents/reviewer/tools/allowed.yaml
@@ -1,3 +1,3 @@
 allowed:
   - read_file
-  - write_file
+  - comment
`)

/** The rest as structured data, the shape a server sends. */
const FILES: DiffFile[] = [
  // The modified file is 40 lines long: the view says how many follow its last hunk.
  { ...PARSED[0], oldLineCount: 39, newLineCount: 40 },
  PARSED[1],
  PARSED[2],
  PARSED[3],
  {
    path: "agents/reviewer/policy.yaml",
    status: "modified",
    hunks: [
      {
        oldStart: 1,
        oldLines: 2,
        newStart: 1,
        newLines: 2,
        lines: [
          { op: "context", text: "# Which tool calls the reviewer may make.", oldLine: 1, newLine: 1 },
          { op: "remove", text: 'tools: "^(read_file|search_notes)$"', oldLine: 2 },
          { op: "add", text: `tools: ${PATTERN}`, newLine: 2 },
        ],
      },
    ],
    oldLineCount: 2,
    newLineCount: 2,
  },
  { path: "agents/reviewer/avatar.png", status: "modified", hunks: [], binary: true },
  { path: "agents/reviewer/transcripts.jsonl", status: "added", hunks: [], tooLarge: true, newLineCount: 48210 },
]

function DiffDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" data-testid="diff-dialog-trigger" />}>
        Review the change
      </DialogTrigger>
      <DialogContent width="lg" data-testid="diff-dialog">
        <DialogHeader>
          <DialogTitle>Review the reviewer's definition</DialogTitle>
          <DialogDescription>Seven files changed. Only the dialog's body scrolls.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <DiffView files={FILES} />
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Back</Button>} />
          <DialogClose render={<Button>Apply</Button>} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function Diff() {
  return (
    <Section
      title="Diff"
      about="DiffView: a modified file with two hunks and collapsed context, an added, a removed and a moved file, a long unbroken line, and binary and too-large summaries. No scroller of its own."
    >
      <Specimen label="DiffView" wide>
        <DiffView files={FILES} data-testid="diff-view-inline" className="w-full" />
      </Specimen>
      <Specimen label="DiffView in a Dialog: the DialogBody scrolls">
        <DiffDialog />
      </Specimen>
      <Specimen label="DiffView with no files">
        <DiffView files={[]} className="w-full" />
      </Specimen>
    </Section>
  )
}
