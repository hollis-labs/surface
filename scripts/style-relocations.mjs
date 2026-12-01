/** One-time, occurrence-accounted relocation of legacy debt. No new-style exemption.
 * Ledger records become inert (and immutable) once present in the comparison base.
 * See docs/style-relocations.md for the review contract and split-file procedure.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { posix, resolve } from "node:path"
import { isDeepStrictEqual } from "node:util"
import ts from "typescript"

export const relocationPath = "style-relocations.json"
export const sha256 = (text) => createHash("sha256").update(text).digest("hex")
const fail = (message) => {
  throw new Error(`style relocation: ${message}`)
}
const git = (root, args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
const at = (root, rev, path) => git(root, ["show", `${rev}:${path}`])
const has = (root, rev, path) => git(root, ["ls-tree", "--name-only", rev, "--", path]).trim() === path
const working = (root, path) => (existsSync(resolve(root, path)) ? readFileSync(resolve(root, path), "utf8") : null)
const hash = (text) => (text === null ? null : sha256(text))
const object = (v) => v && typeof v === "object" && !Array.isArray(v)
const key = (f) => JSON.stringify([f.rule, f.token, f.evidence])
const fieldKeys = (value, allowed) => {
  if (!object(value) || Object.keys(value).some((k) => !allowed.includes(k))) fail("unexpected ledger fields")
}
function safePath(path, pattern) {
  if (typeof path !== "string" || !pattern.test(path) || path.split("/").some((p) => !p || p === "." || p === ".."))
    fail(`invalid path ${path}`)
}
const sourcePattern = /^web\/src\/(?!components\/ui\/|generated\/).+\.[jt]sx?$/
const destinationPattern = /^modules\/[^/]+\/web\/.+\.[jt]sx?$/
function readLedger(text) {
  const ledger = JSON.parse(text)
  fieldKeys(ledger, ["version", "revision", "transfers"])
  if (ledger.version !== 1 || !/^[a-f0-9]{40}$/.test(ledger.revision) || !Array.isArray(ledger.transfers))
    fail("invalid ledger")
  return ledger
}
function checked(root, rev, path, digest) {
  if (!/^[a-f0-9]{64}$/.test(digest)) fail(`invalid digest for ${path}`)
  const text = at(root, rev, path)
  if (sha256(text) !== digest) fail(`source digest mismatch: ${path}`)
  return text
}
function imports(text) {
  const sf = ts.createSourceFile("proof.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  return sf.statements.filter(ts.isImportDeclaration).flatMap((s) => {
    const b = s.importClause?.namedBindings
    return b && ts.isNamedImports(b)
      ? b.elements.map((e) => ({
          local: e.name.text,
          imported: e.propertyName?.text || e.name.text,
          from: s.moduleSpecifier.text,
        }))
      : []
  })
}
/** A formerly local wrapper must demonstrably forward className to the same registry
 * component. Its immutable full source digest is part of the reviewed evidence. */
function legacyBindings(root, rev, sourcePath, source, records) {
  if (!Array.isArray(records)) fail("invalid component import proofs")
  const bindings = {}
  for (const r of records) {
    fieldKeys(r, ["local", "imported", "from", "wrapper", "sha256", "registry"])
    safePath(r.wrapper, sourcePattern)
    if (!/^@\/components\/ui\/[a-z0-9-]+$/.test(r.registry) || bindings[r.local])
      fail("invalid or duplicate wrapper proof")
    if (!imports(source).some((i) => i.local === r.local && i.imported === r.imported && i.from === r.from))
      fail("wrapper import provenance mismatch")
    const relative = posix.normalize(posix.join(posix.dirname(sourcePath), r.from))
    if (!r.from.startsWith(".") || ![relative, `${relative}.ts`, `${relative}.tsx`].includes(r.wrapper))
      fail("wrapper path does not resolve its source import")
    const wrapper = checked(root, rev, r.wrapper, r.sha256)
    const target = imports(wrapper).find((i) => i.imported === r.imported && i.from === r.registry)
    const sf = ts.createSourceFile(r.wrapper, wrapper, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    let forwarded = false
    const visit = (node) => {
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(sf) === target?.local
      )
        forwarded ||= node.attributes.properties.some(
          (a) =>
            ts.isJsxAttribute(a) &&
            a.name.text === "className" &&
            a.initializer &&
            ts.isJsxExpression(a.initializer) &&
            a.initializer.expression &&
            ts.isIdentifier(a.initializer.expression) &&
            a.initializer.expression.text === "className",
        )
      ts.forEachChild(node, visit)
    }
    const exported = sf.statements.find(
      (s) =>
        ts.isFunctionDeclaration(s) &&
        s.name?.text === r.imported &&
        s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
    )
    if (exported) visit(exported)
    if (!forwarded) fail("wrapper does not forward className to the declared registry component")
    bindings[r.local] = { component: r.imported, registry: r.registry }
  }
  return bindings
}
function allowances(dest, oldFindings, newFindings, spent, audit, sourcePath) {
  if (!object(dest.allowances)) fail("missing explicit allowances")
  const used = new Set()
  const counts = {}
  for (const [rule, tokens] of Object.entries(dest.allowances)) {
    // Inline property evidence does not prove its eventual JSX use, especially
    // through local object bindings. No reviewed desktop transfer requires it.
    if (rule === "inline-style-value") fail("inline-style-value transfers are unsupported")
    if (!object(tokens) || !Object.keys(tokens).length) fail("invalid allowance rule")
    for (const [token, pairs] of Object.entries(tokens)) {
      if (!Array.isArray(pairs) || !pairs.length) fail("empty allowance")
      for (const pair of pairs) {
        if (!Array.isArray(pair) || pair.length !== 2 || pair.some((n) => !Number.isSafeInteger(n) || n < 0))
          fail("invalid occurrence pair")
        const [from, to] = pair
        const old = oldFindings[from],
          now = newFindings?.[to]
        if (!old || old.rule !== rule || old.token !== token) fail(`unjustified allowance: ${rule} ${token}`)
        if (spent.has(from) || used.has(to)) fail("duplicate/over-budget occurrence transfer")
        if (!now || now.rule !== rule || now.token !== token || now.evidence !== old.evidence)
          fail(`changed destination styling/provenance: ${dest.path}: ${rule} ${token}`)
        spent.add(from)
        used.add(to)
        const counter = (counts[rule] ||= {})
        counter[token] = (counter[token] || 0) + 1
        audit.push({
          source: sourcePath,
          sourceLine: old.line,
          destination: dest.path,
          destinationLine: now.line,
          rule,
          styleValue: token,
          evidenceSHA256: sha256(old.evidence),
          sourceSyntax: old.witness,
          destinationSyntax: now.witness,
        })
      }
    }
  }
  if (used.size !== newFindings.length) fail(`unclaimed destination findings: ${dest.path}`)
  return counts
}
function addCounts(into, counts) {
  for (const [rule, tokens] of Object.entries(counts))
    for (const [token, count] of Object.entries(tokens)) {
      const bucket = (into[rule] ||= {})
      bucket[token] = (bucket[token] || 0) + count
    }
}
function reclassifiedCounts(entry, totals, original, legacy, budget) {
  const extras = entry.reclassified ?? {}
  if (!object(extras)) fail("invalid reclassification table")
  const out = {}
  for (const [rule, tokens] of Object.entries(extras)) {
    if (!object(tokens) || !Object.keys(tokens).length) fail("invalid reclassification rule")
    for (const [token, proof] of Object.entries(tokens)) {
      fieldKeys(proof, ["count", "reason"])
      const deficit = Math.max(0, (totals[rule]?.[token] || 0) - (budget[rule]?.[token] || 0))
      if (!Number.isSafeInteger(proof.count) || proof.count <= 0 || proof.count !== deficit)
        fail("unjustified reclassification budget")
      if (original.some((f) => f.rule === rule && f.token === token))
        fail("reclassification already detected at source")
      if (proof.reason === "module-path") {
        if (!["module-font", "browser-storage"].includes(rule)) fail("unjustified module-path classification")
      } else if (proof.reason === "registry-wrapper") {
        if (rule !== "component-restyle" || !Object.values(legacy).some((b) => b.component === token.split(":")[0]))
          fail("unjustified registry-wrapper classification")
      } else fail("unknown classification reason")
      ;(out[rule] ||= {})[token] = proof.count
    }
  }
  return out
}

/** Adjust only the base ceiling, before BOTH source and proposed baseline are checked.
 * audit is optional read-only evidence output; it never changes validation. */
export function relocationCeiling(root, base, previous, scanners, audit = []) {
  const baseHasLedger = has(root, base, relocationPath)
  const text = working(root, relocationPath)
  if (text === null) {
    if (baseHasLedger) fail("landed ledger removed")
    return previous
  }
  const ledger = readLedger(text)
  const landed = baseHasLedger ? readLedger(at(root, base, relocationPath)) : null
  if (landed && ledger.revision !== landed.revision) fail("immutable origin revision changed")
  const oldEntries = new Map((landed?.transfers ?? []).map((e) => [e.id, e]))
  const entries = new Map()
  const sources = new Set(),
    destinations = new Set()
  const ceiling = structuredClone(previous)
  for (const entry of ledger.transfers) {
    fieldKeys(entry, ["id", "source", "destinations", "componentImports", "reclassified"])
    if (typeof entry.id !== "string" || !/^[a-z0-9-]+$/.test(entry.id) || entries.has(entry.id))
      fail("invalid or duplicate transfer ID")
    entries.set(entry.id, entry)
    const prior = oldEntries.get(entry.id)
    if (prior && !isDeepStrictEqual(prior, entry)) fail(`landed transfer modified: ${entry.id}`)
    const active = !prior
    fieldKeys(entry.source, ["path", "sha256", "remainingSha256"])
    safePath(entry.source.path, sourcePattern)
    if (sources.has(entry.source.path)) fail("duplicate source: put all splits in one transfer")
    sources.add(entry.source.path)
    if (!Array.isArray(entry.destinations) || !entry.destinations.length) fail("missing destinations")
    for (const dest of entry.destinations) {
      fieldKeys(dest, ["path", "sha256", "allowances"])
      safePath(dest.path, destinationPattern)
      if (destinations.has(dest.path)) fail("duplicate destination")
      destinations.add(dest.path)
    }
    if (!active) continue // Historical evidence is immutable; never replay credit or lock future source changes.
    try {
      git(root, ["merge-base", "--is-ancestor", ledger.revision, base])
    } catch {
      fail("origin revision is not an ancestor of the comparison base")
    }
    const source = checked(root, ledger.revision, entry.source.path, entry.source.sha256)
    const legacy = legacyBindings(root, ledger.revision, entry.source.path, source, entry.componentImports ?? [])
    // All allowed destinations are module web files: rescan immutable original syntax
    // in precisely that classification context, not with relaxed rules.
    const oldFindings = scanners.relocationFindings("modules/relocation/web/proof.tsx", source, legacy)
    const spent = new Set(),
      totals = {}
    if (!has(root, base, entry.source.path) || hash(at(root, base, entry.source.path)) !== entry.source.sha256)
      fail("source differs from comparison base; cannot resurrect historical debt")
    if (hash(working(root, entry.source.path)) !== entry.source.remainingSha256)
      fail("remaining source digest mismatch")
    for (const dest of entry.destinations) {
      if (has(root, base, dest.path)) fail("destination must be new at comparison base")
      if (hash(working(root, dest.path)) !== dest.sha256 || !/^[a-f0-9]{64}$/.test(dest.sha256))
        fail("destination digest mismatch")
      const candidate = working(root, dest.path)
      const now = scanners.relocationFindings(dest.path, candidate)
      for (const c of entry.componentImports ?? []) {
        if (
          now.some((f) => f.rule === "component-restyle" && f.token.startsWith(`${c.imported}:`)) &&
          !imports(candidate).some((i) => i.imported === c.imported && i.from === c.registry)
        )
          fail("destination registry import differs from wrapper target")
      }
      const counts = allowances(dest, oldFindings, now, spent, audit, entry.source.path)
      addCounts(totals, counts)
      ceiling.files[dest.path] = counts
    }
    const remaining = working(root, entry.source.path)
    const inventory = new Map()
    for (const [i, f] of oldFindings.entries())
      if (!spent.has(i)) inventory.set(key(f), (inventory.get(key(f)) || 0) + 1)
    for (const f of remaining === null
      ? []
      : scanners.relocationFindings("modules/relocation/web/proof.tsx", remaining, legacy)) {
      const n = inventory.get(key(f)) || 0
      if (!n) fail("source occurrence retained, duplicated, or restyled instead of moved")
      inventory.set(key(f), n - 1)
    }
    const budget = ceiling.files[entry.source.path] ?? {}
    const extras = reclassifiedCounts(entry, totals, scanners.scanSource(entry.source.path, source), legacy, budget)
    for (const [rule, tokens] of Object.entries(totals))
      for (const [token, count] of Object.entries(tokens)) {
        const debit = count - (extras[rule]?.[token] || 0)
        if (debit < 0 || debit > (budget[rule]?.[token] || 0)) fail(`over-budget source allowance: ${rule} ${token}`)
        if (debit) budget[rule][token] -= debit
      }
  }
  for (const id of oldEntries.keys()) if (!entries.has(id)) fail(`landed transfer removed: ${id}`)
  return ceiling
}
