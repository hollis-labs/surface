# Style and rendered gates

Run `npm run style:check` (also part of `npm run lint` and `make lint`). Run
`npm run test:style` for deliberate failure fixtures. The pre-commit hook runs the
source gate too; hooks require `lefthook install` in each clone.

The source scanner reads TypeScript syntax, including aliased registry component
imports, conditional class expressions, local class constants and inline visual
style properties. It scans views, package sources and **registry/ui**. Registry
theme token definitions are the one authoritative location for values and are
intentionally excluded. Generated installed copies are checked by `ui verify`;
they are not counted a second time. Test files are not production views.

The gate rejects new arbitrary type, tracking, leading, radius or shadow values;
raw CSS variables in utility strings; fixed palette classes; restyling imported
registry components; module/desk font overrides or browser storage; unnamed
icon-size Buttons; and raw `kbd` in views. Existing raw `kbd` uses are tracked in
the baseline rather than adding a Biome rule that would immediately fail old code.
Registry definitions may own styles, but arbitrary values in them still count.
Dynamic classes built outside the file and runtime-computed accessible labels
still need the rendered check and review; this is not a full program analysis.

`style-baseline.json` is existing debt keyed by file, rule and token, with counts.
A new file has no allowance. Replacing one arbitrary size with another cannot
reuse a count. Cleanup must remove its allowance in the same change:

```
npm run style:update
npm run style:check
```

Update refuses additions. Both the proposed source and baseline are compared with
the Git base. Local default is the merge base of HEAD and origin/main; use
`--base <commit>` or `STYLE_BASE_REF` for another reviewed base. CI supplies the PR
base SHA (or the prior push SHA). A missing/invalid base fails closed. For the
first baseline only, when the valid base predates this gate, its allowance is
computed by scanning the base's source with the same scanner. The integrator owns
baseline changes when several branches land together.

## Rendered gallery audit

`npm run audit:rendered -- --out <artifact-directory>` launches the actual gallery
through Vite and headless Chrome, with populated fixtures at 1280 and 390 in the
Blade Runner and Matte Black palettes. Set `CHROME` if it is not in a standard
Linux location. It does not use Chrome's hide-scrollbars flag. It checks rendered
sizes, faces, unintended text clipping, control names and browser/third-party
scrollbars. A known-good scene and deliberately broken scene run through the same
measurement on every invocation; blank fixtures fail.

CI runs this on every PR and uploads `audit.json`, `audit.md`, detector-control
results and screenshots. Existing debt lives in `scripts/rendered-baseline.json`.
The initial reviewed capture uses `--record`; it refuses to replace a baseline.
`--update` can remove observations only. CI also compares a proposed baseline with
the base revision so changing the JSON cannot bless a new failure.

**The opt-in Foundation preview** (`data-foundation` beside `data-palette` on its boundary) draws its own
type scale. Text is judged by its nearest palette boundary: under a Foundation boundary its sizes must be one
of that boundary's own type roles (read from `--type-<role>-size`, so text scaling and the root size apply);
anything else fails as `Foundation text size`. A standalone Cite chip uses `size="label"` for that reason. Under any other palette boundary,
including a shipped palette nested inside a preview, the sizes go to the shipped contract and the baseline
exactly as before. Foundation sizes are never written to the baseline.

**Coverage is gallery specimens, not all module states.** Open popovers/dialogs,
real xterm sessions and the populated ops/desk/usage/registry/chat states need
additional fixtures and acceptance runs. The table and screenshots do not claim
those views passed. Existing clipping and scrollbar findings remain explicit in
the rendered baseline; passing means no added debt, not zero existing defects.
Screenshots show the 900px viewport; the measurement also examines laid-out content
inside each scrollable gallery section.

The independent examples consumer's fixtures are scanned by the same gate. Reusable module
implementation debt is maintained by the collection. Removing legacy module copies removes
only those files' baseline entries; landed `style-relocations.json` entries stay unchanged as
historical proof, and cannot grant credit to new files.
