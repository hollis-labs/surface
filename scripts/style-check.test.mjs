import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { execFileSync } from "node:child_process"
import { scanSource, run } from "./style-check.mjs"

// Fixtures have their own Git histories, independent of the CI event commit.
delete process.env.STYLE_BASE_REF

test("audit CLI cannot be combined with baseline mutation", () => {
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [new URL("./style-check.mjs", import.meta.url).pathname, "--relocation-audit", "--update"],
        { stdio: "pipe" },
      ),
    (error) => error.status === 1 && /is read-only/.test(error.stderr.toString()),
  )
})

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
  const found = scanSource(
    "modules/demo/web/new.tsx",
    'import {Button} from "@/components/ui/button"; const V=()=> <Button className="type-body" />',
  )
  assert.ok(found.some((finding) => finding.rule === "component-restyle"))
})
test("rejects every padding override including responsive and state variants", () => {
  for (const component of ["Button", "Input", "Badge", "Kbd"])
    for (const padding of ["p", "px", "py", "pt", "pb", "pl", "pr", "ps", "pe"])
      for (const prefix of ["", "sm:", "hover:", "sm:hover:"])
        assert.ok(
          scanSource(
            "modules/demo/web/new.tsx",
            `import {${component}} from "@/components/ui/example"; const V=()=> <${component} className="${prefix}${padding}-8" />`,
          ).some((finding) => finding.rule === "component-restyle"),
          `${component} ${prefix}${padding}`,
        )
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

// Relocation fixtures use immutable Git blobs and real candidate source. The ledger is
// data under test; rehashing it must never turn changed styling into legacy evidence.
import { relocationFindings, countFindings } from "./style-check.mjs"
import { sha256, relocationPath, relocationCeiling } from "./style-relocations.mjs"

const oldPath = "web/src/cards/entity.tsx"
const newPath = "modules/ops/web/entity-card.tsx"
const legacyCard =
  'import {Badge} from "@/components/ui/badge"; export const Card=()=> <Badge className="font-mono text-primary"/>; export const load=()=>localStorage.getItem("placement")'
function relocationFixture(fn, original = legacyCard, extraFiles = {}) {
  const root = mkdtempSync(join(tmpdir(), "surface-style-relocation-"))
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim()
  const write = (p, body) => {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), body)
  }
  const read = (p) => readFileSync(join(root, p), "utf8")
  const remove = (p) => rmSync(join(root, p), { force: true })
  const save = (ledger) => write(relocationPath, JSON.stringify(ledger))
  try {
    git("init")
    git("config", "user.email", "test@example.invalid")
    git("config", "user.name", "Style Test")
    write(oldPath, original)
    for (const [p, text] of Object.entries(extraFiles)) write(p, text)
    git("add", ".")
    git("commit", "-m", "legacy source")
    run(root, { base: "HEAD", update: true })
    git("add", ".")
    git("commit", "-m", "legacy baseline")
    const revision = git("rev-parse", "HEAD")
    git("update-ref", "refs/remotes/origin/main", revision)
    const baseline = JSON.parse(read("style-baseline.json"))
    const prepare = (destinations = { [newPath]: original }, remaining = null, componentImports = []) => {
      if (remaining === null) remove(oldPath)
      else write(oldPath, remaining)
      const legacy = Object.fromEntries(
        componentImports.map((c) => [c.local, { component: c.imported, registry: c.registry }]),
      )
      const sourceFindings = relocationFindings("modules/relocation/web/proof.tsx", original, legacy)
      const used = new Set(),
        totals = {}
      const dests = Object.entries(destinations).map(([path, text]) => {
        write(path, text)
        const allowances = {}
        for (const [to, f] of relocationFindings(path, text).entries()) {
          const from = sourceFindings.findIndex(
            (o, i) => !used.has(i) && o.rule === f.rule && o.token === f.token && o.evidence === f.evidence,
          )
          assert.notEqual(from, -1, `fixture has no original evidence for ${f.rule}: ${f.token}`)
          used.add(from)
          ;((allowances[f.rule] ??= {})[f.token] ??= []).push([from, to])
          ;(totals[f.rule] ??= {})[f.token] = (totals[f.rule][f.token] ?? 0) + 1
        }
        return { path, sha256: sha256(text), allowances }
      })
      const reclassified = {}
      for (const [rule, tokens] of Object.entries(totals))
        for (const [token, count] of Object.entries(tokens)) {
          const deficit = count - (baseline.files[oldPath]?.[rule]?.[token] ?? 0)
          if (deficit > 0)
            (reclassified[rule] ??= {})[token] = {
              count: deficit,
              reason: rule === "component-restyle" ? "registry-wrapper" : "module-path",
            }
        }
      const ledger = {
        version: 1,
        revision,
        transfers: [
          {
            id: "entity-split",
            source: {
              path: oldPath,
              sha256: sha256(original),
              remainingSha256: remaining === null ? null : sha256(remaining),
            },
            destinations: dests,
            componentImports,
            reclassified,
          },
        ],
      }
      save(ledger)
      // Proposed baseline is explicit and scoped to the moved/split source only.
      const proposed = structuredClone(baseline)
      delete proposed.files[oldPath]
      for (const [path, text] of Object.entries({
        ...destinations,
        ...(remaining === null ? {} : { [oldPath]: remaining }),
      })) {
        const found = countFindings(scanSource(path, text)).files[path]
        if (found) proposed.files[path] = found
      }
      write("style-baseline.json", JSON.stringify(proposed))
      return ledger
    }
    fn({ root, git, write, read, remove, save, prepare, revision, baseline, original })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("verified relocation admits only existing syntax and narrowly reclassified font/storage", () =>
  relocationFixture(({ root, prepare, baseline, revision }) => {
    const ledger = prepare()
    const audit = []
    relocationCeiling(root, revision, baseline, { scanSource, relocationFindings }, audit)
    assert.ok(audit.some((f) => f.rule === "module-font" && f.sourceSyntax === '"font-mono text-primary"'))
    assert.ok(audit.some((f) => f.rule === "browser-storage" && f.sourceSyntax === 'localStorage.getItem("placement")'))
    assert.equal(ledger.transfers[0].reclassified["module-font"]["font-mono"].count, 1)
    run(root)
  }))

test("one immutable source splits across three module files with its remainder still enforced", () => {
  const imports = 'import {Badge} from "@/components/ui/badge";\n'
  const a = 'export const Ops=()=> <Badge className="font-mono text-primary"/>;\n'
  const b = 'export const Registry=()=> <div className="text-[11px]"/>;\n'
  const c = 'export const Tracker=()=> <span className="rounded-[3px]"/>;\n'
  const keep = 'export const Generic=()=> <span className="text-[12px]"/>;\n'
  relocationFixture(
    ({ root, prepare, write, save }) => {
      const ledger = prepare(
        {
          [newPath]: imports + a,
          "modules/registry/web/entity-card.tsx": b,
          "modules/trackers/web/entity-card.tsx": c,
        },
        imports + keep,
      )
      run(root)
      write(oldPath, imports + keep + a)
      ledger.transfers[0].source.remainingSha256 = sha256(imports + keep + a)
      save(ledger)
      assert.throws(() => run(root), /retained, duplicated, or restyled/)
    },
    imports + a + b + c + keep,
  )
})

test("new candidate styles fail before and after an attacker refreshes the candidate digest", () =>
  relocationFixture(({ root, prepare, write, save }) => {
    const ledger = prepare()
    const changed = legacyCard.replace("font-mono text-primary", "font-mono text-warning")
    write(newPath, changed)
    assert.throws(() => run(root), /destination digest mismatch/)
    ledger.transfers[0].destinations[0].sha256 = sha256(changed)
    save(ledger)
    assert.throws(() => run(root), /changed destination styling\/provenance/)
    assert.throws(() => run(root, { update: true }), /changed destination styling\/provenance/)
  }))

test("a newly appended style occurrence cannot hide behind the transfer or baseline", () =>
  relocationFixture(({ root, prepare, write, save, read }) => {
    const ledger = prepare()
    const changed = legacyCard + '; const Extra=()=> <div className="text-[99px]"/>'
    write(newPath, changed)
    ledger.transfers[0].destinations[0].sha256 = sha256(changed)
    save(ledger)
    const baseline = JSON.parse(read("style-baseline.json"))
    baseline.files[newPath]["arbitrary-type"] = { "text-[99px]": 1 }
    write("style-baseline.json", JSON.stringify(baseline))
    assert.throws(() => run(root), /unclaimed destination findings/)
  }))

test("same tokens in a changed class expression or local constant are not unchanged provenance", () => {
  for (const original of [
    'import {Badge} from "@/components/ui/badge"; const hot=true; const Card=()=> <Badge className={hot ? "text-primary" : ""}/>',
    'import {Badge} from "@/components/ui/badge"; const cls="text-primary"; const Card=()=> <Badge className={cls}/>',
  ])
    relocationFixture(({ root, prepare, write, save }) => {
      const ledger = prepare()
      const changed = original.includes("hot ?")
        ? original.replace("const hot=true", "const hot=false")
        : original.replace('"text-primary"', '"text-primary font-bold"')
      write(newPath, changed)
      ledger.transfers[0].destinations[0].sha256 = sha256(changed)
      save(ledger)
      assert.throws(() => run(root), /changed destination styling\/provenance/)
    }, original)
})

test("old data strings cannot be reinterpreted as new JSX styling", () =>
  relocationFixture(({ root, prepare, write, save }) => {
    const ledger = prepare()
    const changed = 'export const V=()=> <div className="font-mono"/>'
    write(newPath, changed)
    ledger.transfers[0].destinations[0].sha256 = sha256(changed)
    save(ledger)
    assert.throws(() => run(root), /changed destination styling\/provenance/)
  }, 'export const example="font-mono"'))

test("inline style transfers fail closed, including changed targets and local bindings", () => {
  for (const [original, changed] of [
    ["export const Card=()=> <div style={{fontSize:11}}/>", "export const Card=()=> <span style={{fontSize:11}}/>"],
    [
      "const appearance={fontSize:11}; export const Card=()=> <div style={appearance}/>",
      "const appearance={fontSize:11}; export const Card=()=> <span style={appearance}/>",
    ],
    [
      "const appearance={fontSize:11}; export const Card=()=> <div style={appearance}/>",
      'const appearance={fontSize:11}; export const Card=()=> <div style={{...appearance, color:"red"}}/>',
    ],
    [
      'import {Badge as Target} from "@/components/ui/badge"; export const Card=()=> <Target style={{fontSize:11}}/>',
      'import {Button as Target} from "@/components/ui/button"; export const Card=()=> <Target style={{fontSize:11}}/>',
    ],
    ["export const Card=()=> <div style={{fontSize:11}}/>", "export const Card=()=> <div style={{fontSize:11}}/>"],
  ])
    relocationFixture(({ root, prepare, write, save }) => {
      const ledger = prepare()
      write(newPath, changed)
      ledger.transfers[0].destinations[0].sha256 = sha256(changed)
      save(ledger)
      assert.throws(() => run(root), /inline-style-value transfers are unsupported/)
    }, original)
})

test("intrinsic conditional styles retain their full expression provenance", () => {
  const original = 'const hot=true; export const Card=()=> <div className={hot ? "font-mono" : ""}/>'
  for (const changed of [original.replace("hot ?", "!hot ?"), original.replace("hot=true", "hot=false")])
    relocationFixture(({ root, prepare, write, save }) => {
      const ledger = prepare()
      write(newPath, changed)
      ledger.transfers[0].destinations[0].sha256 = sha256(changed)
      save(ledger)
      assert.throws(() => run(root), /changed destination styling\/provenance/)
    }, original)
})

test("immutable source, destination and remainder digests fail closed", () => {
  for (const mutate of [
    (l) => {
      l.transfers[0].source.sha256 = "0".repeat(64)
    },
    (l) => {
      l.transfers[0].source.remainingSha256 = "0".repeat(64)
    },
    (l) => {
      l.transfers[0].destinations[0].sha256 = "0".repeat(64)
    },
    (l) => {
      l.revision = "HEAD"
    },
  ])
    relocationFixture(({ root, prepare, save }) => {
      const ledger = prepare()
      mutate(ledger)
      save(ledger)
      assert.throws(() => run(root), /digest mismatch|invalid ledger/)
    })
})

test("unjustified rule/token claims and reclassification increases are rejected", () => {
  for (const mutate of [
    (l) => {
      l.transfers[0].destinations[0].allowances["module-font"]["font-sans"] =
        l.transfers[0].destinations[0].allowances["module-font"]["font-mono"]
      delete l.transfers[0].destinations[0].allowances["module-font"]["font-mono"]
    },
    (l) => {
      l.transfers[0].reclassified["module-font"]["font-mono"].count = 2
    },
    (l) => {
      l.transfers[0].reclassified["component-restyle"] = { "Badge:text-primary": { count: 1, reason: "module-path" } }
    },
    (l) => {
      l.transfers[0].reclassified["module-font"]["font-mono"].reason = "approved-any-style"
    },
  ])
    relocationFixture(({ root, prepare, save }) => {
      const ledger = prepare()
      mutate(ledger)
      save(ledger)
      assert.throws(() => run(root), /unjustified|unknown classification reason/)
    })
})

test("duplicate and over-budget transfers cannot multiply old occurrences", () => {
  for (const kind of ["pair", "split", "source", "destination"])
    relocationFixture(({ root, prepare, write, save }) => {
      const ledger = prepare(),
        entry = ledger.transfers[0],
        dest = entry.destinations[0]
      if (kind === "pair")
        dest.allowances["module-font"]["font-mono"].push([...dest.allowances["module-font"]["font-mono"][0]])
      if (kind === "split") {
        const other = { ...structuredClone(dest), path: "modules/registry/web/entity-card.tsx" }
        write(other.path, legacyCard)
        entry.destinations.push(other)
      }
      if (kind === "source") ledger.transfers.push({ ...structuredClone(entry), id: "another-source-claim" })
      if (kind === "destination") entry.destinations.push(structuredClone(dest))
      save(ledger)
      assert.throws(() => run(root), /duplicate/)
    })
})

test("real old syntax still cannot exceed the source's committed debt budget", () =>
  relocationFixture(({ root, prepare, git, write, baseline, save }) => {
    // Simulate an already-burned allowance; the historical token cannot resurrect it.
    delete baseline.files[oldPath]["component-restyle"]["Badge:text-primary"]
    write("style-baseline.json", JSON.stringify(baseline))
    git("add", ".")
    git("commit", "-m", "burned allowance")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    const ledger = prepare()
    delete ledger.transfers[0].reclassified["component-restyle"]
    save(ledger)
    assert.throws(() => run(root), /over-budget source allowance/)
  }))

test("normal growth rejection still covers unrelated files and the proposed baseline", () =>
  relocationFixture(({ root, prepare, write, read, remove }) => {
    prepare()
    const extra = "modules/new/web/new.tsx"
    write(extra, 'const V=()=> <div className="text-[99px]"/>')
    assert.throws(() => run(root, { update: true }), /base allows 0/)
    remove(extra)
    const baseline = JSON.parse(read("style-baseline.json"))
    baseline.files[extra] = { "arbitrary-type": { "text-[99px]": 1 } }
    write("style-baseline.json", JSON.stringify(baseline))
    assert.throws(() => run(root), /base baseline allows 0/)
  }))

test("after landing transfers are inert: normal cleanup works, deleted debt cannot return", () =>
  relocationFixture(({ root, prepare, write, git, read, save }) => {
    prepare()
    run(root)
    git("add", ".")
    git("commit", "-m", "reviewed relocation")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    write(newPath, legacyCard.replace("font-mono ", ""))
    assert.throws(() => run(root), /remove stale debt/)
    run(root, { update: true })
    run(root)
    git("add", ".")
    git("commit", "-m", "burn module font")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    write(newPath, legacyCard)
    assert.throws(() => run(root), /base allows 0/)
    const ledger = JSON.parse(read(relocationPath))
    ledger.transfers[0].destinations[0].sha256 = "0".repeat(64)
    save(ledger)
    assert.throws(() => run(root), /landed transfer modified/)
  }))

test("landed evidence cannot be removed or retargeted", () => {
  for (const kind of ["file", "entry", "origin"])
    relocationFixture(({ root, prepare, git, remove, save }) => {
      const ledger = prepare()
      run(root)
      git("add", ".")
      git("commit", "-m", "relocation")
      git("update-ref", "refs/remotes/origin/main", "HEAD")
      if (kind === "file") remove(relocationPath)
      if (kind === "entry") {
        ledger.transfers = []
        save(ledger)
      }
      if (kind === "origin") {
        ledger.revision = "0".repeat(40)
        save(ledger)
      }
      assert.throws(() => run(root), /landed ledger removed|landed transfer removed|immutable origin/)
    })
})

test("only a verified old wrapper import can justify newly classified registry styles", () => {
  const wrapperPath = "web/src/cards/BarButton.tsx"
  const wrapper =
    'import {BarButton as Kit} from "@/components/ui/bar-button"; export function BarButton({className,...props}){return <Kit {...props} className={className}/>};'
  const original = 'import {BarButton} from "./BarButton"; export const V=()=> <BarButton className="bg-accent"/>'
  const candidate = original.replace("./BarButton", "@/components/ui/bar-button")
  relocationFixture(
    ({ root, prepare, save, write }) => {
      const ledger = prepare({ [newPath]: candidate }, null, [
        {
          local: "BarButton",
          imported: "BarButton",
          from: "./BarButton",
          wrapper: wrapperPath,
          sha256: sha256(wrapper),
          registry: "@/components/ui/bar-button",
        },
      ])
      run(root)
      ledger.transfers[0].componentImports[0].sha256 = "0".repeat(64)
      save(ledger)
      assert.throws(() => run(root), /source digest mismatch/)
      ledger.transfers[0].componentImports[0].sha256 = sha256(wrapper)
      const changed = candidate.replace("ui/bar-button", "ui/different")
      write(newPath, changed)
      ledger.transfers[0].destinations[0].sha256 = sha256(changed)
      save(ledger)
      assert.throws(() => run(root), /registry import differs/)
    },
    original,
    { [wrapperPath]: wrapper },
  )
})

test("an immutable-looking revision outside the base history cannot grant credit", () =>
  relocationFixture(({ root, prepare, git, save }) => {
    const ledger = prepare()
    ledger.revision = git("commit-tree", git("rev-parse", "HEAD^{tree}"), "-m", "unrelated root")
    save(ledger)
    assert.throws(() => run(root), /not an ancestor/)
  }))

test("an upstream source edit requires fresh review instead of transferring stale provenance", () =>
  relocationFixture(({ root, prepare, git, write }) => {
    write(oldPath, `${legacyCard}\n// source edited since the pinned revision\n`)
    git("add", oldPath)
    git("commit", "-m", "upstream edit")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    prepare()
    assert.throws(() => run(root), /source differs from comparison base/)
  }))

test("same token counts on a different element or registry component cannot borrow evidence", () => {
  for (const [original, changed] of [
    ['export const V=()=> <div className="text-[11px]"/>', 'export const V=()=> <span className="text-[11px]"/>'],
    [
      'import {Badge} from "@/components/ui/badge"; export const V=()=> <Badge className="text-primary"/>',
      'import {Badge} from "@/components/ui/different"; export const V=()=> <Badge className="text-primary"/>',
    ],
  ])
    relocationFixture(({ root, prepare, write, save }) => {
      const ledger = prepare()
      write(newPath, changed)
      ledger.transfers[0].destinations[0].sha256 = sha256(changed)
      save(ledger)
      assert.throws(() => run(root), /changed destination styling\/provenance/)
    }, original)
})
