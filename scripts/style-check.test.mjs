import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { execFileSync } from "node:child_process"
import { scanSource, run } from "./style-check.mjs"

// Fixtures have their own Git histories, independent of the CI event commit.
delete process.env.STYLE_BASE_REF

const source =
  'import { Button as Action } from "@/components/ui/button"; export const V = () => <Action size="icon-sm" className="text-[11px] bg-red-500 px-2" />'
test("recognizes aliases and registry source; preserves diagnostics", () => {
  const found = scanSource("registry/ui/fixture.tsx", source)
  for (const rule of ["arbitrary-type", "fixed-palette", "component-restyle", "icon-name"])
    assert.ok(
      found.some((f) => f.rule === rule),
      rule,
    )
  assert.ok(found.every((f) => f.line === 1))
})
test("allows placement and accessible named icon variants", () => {
  assert.deepEqual(
    scanSource(
      "modules/demo/web/a.tsx",
      'import {Button} from "@/components/ui/button"; const V=()=> <Button size="icon-sm" aria-label="Close" className="ml-auto w-full flex-1"/>',
    ),
    [],
  )
})
test("role utilities cannot restyle registry controls", () => {
  const found = scanSource("modules/demo/web/new.tsx",
    'import {Button} from "@/components/ui/button"; const V=()=> <Button className="type-body" />',
  )
  assert.ok(found.some((finding) => finding.rule === "component-restyle"))
})
test("rejects every padding override including responsive and state variants", () => {
  for (const component of ["Button", "Input", "Badge", "Kbd"])
    for (const padding of ["p", "px", "py", "pt", "pb", "pl", "pr", "ps", "pe"])
      for (const prefix of ["", "sm:", "hover:", "sm:hover:"])
        assert.ok(scanSource("modules/demo/web/new.tsx",
          `import {${component}} from "@/components/ui/example"; const V=()=> <${component} className="${prefix}${padding}-8" />`,
        ).some((finding) => finding.rule === "component-restyle"), `${component} ${prefix}${padding}`)
})
test("resolves class expressions and local constants; ignores comments", () => {
  const found = scanSource(
    "web/src/desk/a.tsx",
    'import {Button} from "@/components/ui/button"; const cls="px-2"; const V=()=> <Button className={cn(cls, ok ? "bg-card" : "font-bold")}/>; // text-[25px]',
  )
  assert.equal(found.filter((f) => f.rule === "component-restyle").length, 3)
  assert.ok(!found.some((f) => f.rule === "arbitrary-type"))
})
test("covers non-type rules and browser storage", () => {
  const found = scanSource(
    "modules/demo/web/a.tsx",
    'const c="tracking-[.2em] leading-[17px] rounded-[3px] shadow-[0_0_2px] bg-[var(--foo)] font-mono"; const x = window.localStorage; const V=()=> <kbd>Esc</kbd>',
  )
  for (const rule of ["arbitrary-style", "raw-variable", "module-font", "browser-storage", "raw-kbd"])
    assert.ok(
      found.some((f) => f.rule === rule),
      rule,
    )
})
test("CSS values outside the authoritative theme remain visible debt", () => {
  assert.equal(scanSource("registry/ui/a.css", ".a { font-size: 11px; border-radius: var(--radius); }").length, 1)
})
function fixture(fn) {
  const root = mkdtempSync(join(tmpdir(), "surface-style-test-"))
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe", encoding: "utf8" }).trim()
  const write = (p, body) => {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), body)
  }
  try {
    git("init")
    git("config", "user.email", "test@example.invalid")
    git("config", "user.name", "Style Test")
    write("modules/demo/web/a.tsx", 'export const V=()=> <div className="text-[11px] text-[11px]"/>')
    git("add", ".")
    git("commit", "-m", "source before style gate")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    run(root, { update: true })
    git("add", ".")
    git("commit", "-m", "initial baseline")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    fn({ root, git, write })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
test("clean source passes; added violation fails even after rewriting baseline", () =>
  fixture(({ root, write }) => {
    run(root)
    write("modules/demo/web/new.tsx", 'export const V=()=> <div className="text-[11px]"/>')
    assert.throws(() => run(root), /new.tsx: arbitrary-type/)
    assert.throws(() => run(root, { update: true }), /base allows 0/)
    const baseline = JSON.parse(readFileSync(join(root, "style-baseline.json"), "utf8"))
    baseline.files["modules/demo/web/new.tsx"] = { "arbitrary-type": { "text-[11px]": 1 } }
    write("style-baseline.json", JSON.stringify(baseline))
    assert.throws(() => run(root), /base baseline allows 0/)
  }))
test("same count with a different arbitrary size cannot replace debt", () =>
  fixture(({ root, write }) => {
    write("modules/demo/web/a.tsx", 'export const V=()=> <div className="text-[12px] text-[11px]"/>')
    assert.throws(() => run(root, { update: true }), /text-\[12px\].*base allows 0/)
  }))
test("cleanup must shrink baseline and cannot replenish it later", () =>
  fixture(({ root, write, git }) => {
    write("modules/demo/web/a.tsx", 'export const V=()=> <div className="text-[11px]"/>')
    assert.throws(() => run(root), /remove stale debt/)
    run(root, { update: true })
    run(root)
    git("add", ".")
    git("commit", "-m", "burn one allowance")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    write("modules/demo/web/a.tsx", 'export const V=()=> <div className="text-[11px] text-[11px]"/>')
    assert.throws(() => run(root, { update: true }), /base allows 1/)
  }))
test("missing Git base fails closed", () =>
  fixture(({ root }) => {
    assert.throws(() => run(root, { base: "not-a-ref" }))
  }))

test("inline type and visual overrides cannot bypass class scanning", () => {
  const found = scanSource(
    "modules/demo/web/a.tsx",
    'const V = () => <div style={{fontSize: 11, letterSpacing: ".2em", borderRadius: "var(--radius)"}}>Text</div>',
  )
  assert.equal(found.filter((f) => f.rule === "inline-style-value").length, 2)
})

test("malformed committed and working baselines fail closed", () =>
  fixture(({ root, write, git }) => {
    write("style-baseline.json", "invalid json")
    assert.throws(() => run(root))
    git("add", ".")
    git("commit", "-m", "corrupt baseline")
    assert.throws(() => run(root, { base: "HEAD", update: true }))
  }))
