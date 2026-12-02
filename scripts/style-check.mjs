#!/usr/bin/env node
/** Source style gate. Theme tokens are defined only in registry/theme; generated copies
 * are checked by ui verify. A baseline records existing debt, never permission to add it.
 * Normal --update can only remove debt; reviewed relocations use the provenance ledger.
 * The initial baseline is bootstrapped once by comparing
 * both source trees with the same scanner; subsequent revisions compare committed debt.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { relocationCeiling } from "./style-relocations.mjs"

export const baselinePath = "style-baseline.json"
const sourcePath = (p) =>
  /^(examples\/web\/src\/|web\/src\/|modules\/[^/]+\/web\/|packages\/[^/]+\/src\/|registry\/ui\/)/.test(p) &&
  /\.(tsx?|jsx?|css)$/.test(p) &&
  !/^(?:examples\/)?web\/src\/(components\/ui\/|generated\/)/.test(p) &&
  !/\.(test|spec)\.[cm]?[jt]sx?$/.test(p)
const modulePath = (p) => /^(modules\/[^/]+\/web\/|web\/src\/desk\/)/.test(p)
const fixedColor =
  /(?:^|:)(?:text|bg|border|ring|fill|stroke|outline|decoration|from|via|to)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\/[^ ]+)?$/
function ruleFor(token) {
  if (/(?:^|:)text-\[(?:length:)?[^\]]*(?:px|rem|em|vw|vh|%)[^\]]*\]/.test(token)) return "arbitrary-type"
  if (/(?:^|:)(?:tracking|leading|rounded(?:-[trblse]{1,2})?|shadow)-\[/.test(token)) return "arbitrary-style"
  if (/var\(--/.test(token)) return "raw-variable"
  if (fixedColor.test(token)) return "fixed-palette"
}
const styleOverride = (token) =>
  /(?:^|:)(?:type-|text-|font-|bg-|rounded(?:-|$)|shadow(?:-|$)|border-(?![0-9]+(?:$|\/)|[trblxyse](?:-|$)))/.test(
    token,
  )
const densityOverride = (token) => /(?:^|:)(?:h-|size-|p(?:[xytrblse])?-)/.test(token)

export function scanSource(path, text) {
  return scan(path, text)
}

/** Proof scanner only: normal diagnostics and classification are unchanged. */
export function relocationFindings(path, text, legacyComponents = {}) {
  return scan(path, text, { legacyComponents })
}

function scan(path, text, proof) {
  const findings = []
  const add = (rule, token, node, witness = node) => {
    const finding = { path, rule, token, line: node ? sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 : 1 }
    if (proof) {
      finding.evidence = evidence(witness)
      finding.witness = witness.getText(sf)
    }
    findings.push(finding)
  }
  if (path.endsWith(".css")) {
    for (const match of text.matchAll(
      /\b(font-size|letter-spacing|line-height|border-radius|box-shadow)\s*:\s*([^;}]+)/g,
    )) {
      if (!/var\(--|inherit|initial|unset|normal|none/.test(match[2]))
        findings.push({
          path,
          rule: "css-style-value",
          token: `${match[1]}:${match[2].trim()}`,
          line: text.slice(0, match.index).split("\n").length,
        })
    }
    return findings
  }
  const sf = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const components = new Map()
  const componentOrigins = new Map()
  const origin = (specifier) => specifier.replace(/^.*(?:components|registry)\/ui\//, "ui/")
  const declarations = new Map()
  for (const s of sf.statements) {
    if (
      ts.isImportDeclaration(s) &&
      /(?:@\/components\/ui\/|(?:\.\.?\/)+.*(?:components\/ui|registry\/ui)\/)/.test(s.moduleSpecifier.text)
    ) {
      const bindings = s.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings))
        for (const e of bindings.elements) {
          components.set(e.name.text, e.propertyName?.text || e.name.text)
          componentOrigins.set(e.name.text, origin(s.moduleSpecifier.text))
        }
    }
  }
  for (const [local, binding] of Object.entries(proof?.legacyComponents ?? {})) {
    components.set(local, binding.component)
    componentOrigins.set(local, origin(binding.registry))
  }
  // Tokenize AST expressions, preserving string contents and operators but ignoring
  // formatting/comments. Follow local constants so changing a class binding cannot
  // borrow the unchanged identifier's evidence. No candidate-supplied text rewrites.
  const evidence = (node, seen = new Set()) => {
    if (!node) return ""
    // A literal's enclosing expression decides when/how it styles an element.
    // Preserve that expression for intrinsic elements too, not just registry controls.
    for (let parent = node; parent && parent !== sf; parent = parent.parent) {
      if (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent)) {
        node = ts.isVariableDeclaration(parent) ? parent.initializer : parent
        break
      }
    }
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, node.getText(sf))
    const tokens = []
    while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) tokens.push([scanner.getToken(), scanner.getTokenText()])
    const bindings = new Map()
    const visit = (child) => {
      if (ts.isIdentifier(child) && declarations.has(child.text) && !seen.has(child.text))
        bindings.set(child.text, evidence(declarations.get(child.text), new Set([...seen, child.text])))
      ts.forEachChild(child, visit)
    }
    visit(node)
    let context = ""
    for (let parent = node; parent && parent !== sf; parent = parent.parent) {
      if (ts.isJsxAttribute(parent)) {
        const tag = parent.parent.parent.tagName.getText(sf)
        context = `jsx:${componentOrigins.get(tag) || "intrinsic"}:${components.get(tag) || tag}:${parent.name.getText(sf)}`
        break
      }
      if (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent)) {
        context = `${ts.SyntaxKind[parent.kind]}:${parent.name.getText(sf)}`
        break
      }
    }
    return JSON.stringify({ context, tokens, bindings: [...bindings].sort(([a], [b]) => a.localeCompare(b)) })
  }
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      declarations.set(node.name.text, node.initializer)
    ts.forEachChild(node, collect)
  }
  collect(sf)
  const literals = (node, seen = new Set()) => {
    if (!node) return []
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text]
    if (ts.isTemplateExpression(node))
      return [node.head.text, ...node.templateSpans.flatMap((s) => [...literals(s.expression, seen), s.literal.text])]
    if (ts.isIdentifier(node) && declarations.has(node.text) && !seen.has(node.text))
      return literals(declarations.get(node.text), new Set([...seen, node.text]))
    const out = []
    ts.forEachChild(node, (c) => {
      out.push(...literals(c, seen))
    })
    return out
  }
  const walk = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      for (const token of node.text.split(/\s+/).filter(Boolean)) {
        const rule = ruleFor(token)
        if (rule) add(rule, token, node)
        if (modulePath(path) && /(?:^|:)font-(?:mono|sans)$/.test(token)) add("module-font", token, node)
      }
    }
    if (
      ts.isPropertyAssignment(node) &&
      /^(fontSize|letterSpacing|lineHeight|borderRadius|boxShadow)$/.test(node.name.getText(sf).replace(/["']/g, ""))
    ) {
      const value = node.initializer
      if (
        ts.isNumericLiteral(value) ||
        ((ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) &&
          !/^(?:var\(--|inherit$|initial$|unset$|normal$|none$)/.test(value.text))
      ) {
        add("inline-style-value", `${node.name.getText(sf)}:${value.getText(sf)}`, node)
      }
    }
    if (modulePath(path) && ts.isIdentifier(node) && /^(localStorage|sessionStorage)$/.test(node.text)) {
      let use = node
      while (use.parent && (ts.isPropertyAccessExpression(use.parent) || ts.isCallExpression(use.parent)))
        use = use.parent
      add("browser-storage", node.text, node, use)
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const name = node.tagName.getText(sf)
      const component = components.get(name)
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute)
      const attr = (n) => attrs.find((a) => a.name.getText(sf) === n)
      if (name === "kbd" && !path.startsWith("registry/ui/")) add("raw-kbd", "kbd", node)
      if (component) {
        for (const value of literals(attr("className")?.initializer))
          for (const token of value.split(/\s+/).filter(Boolean)) {
            if (styleOverride(token) || (/^(Button|Badge|Input|Kbd)$/.test(component) && densityOverride(token)))
              add("component-restyle", `${component}:${token}`, node, attr("className"))
          }
        if (
          component === "Button" &&
          literals(attr("size")?.initializer).some((s) => s.startsWith("icon")) &&
          !attr("aria-label") &&
          !attr("aria-labelledby")
        )
          add("icon-name", "Button:icon", node, attr("size"))
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)
  return findings
}
export function countFindings(findings) {
  const files = {}
  for (const { path, rule, token } of findings) {
    const rules = (files[path] ||= {})
    const tokens = (rules[rule] ||= {})
    tokens[token] = (tokens[token] || 0) + 1
  }
  return JSON.parse(
    JSON.stringify({ version: 1, files }, (key, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value,
    ),
  )
}
export function differences(actual, allowed, label) {
  const errors = []
  for (const [path, rules] of Object.entries(actual.files))
    for (const [rule, tokens] of Object.entries(rules))
      for (const [token, count] of Object.entries(tokens)) {
        const limit = allowed.files[path]?.[rule]?.[token] || 0
        if (count > limit)
          errors.push(`${path}: ${rule}: ${JSON.stringify(token)} has ${count}, ${label} allows ${limit}`)
      }
  return errors
}
const git = (root, args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
export function scanTree(root, ref) {
  const files = (
    ref
      ? git(root, ["ls-tree", "-r", "--name-only", ref])
      : git(root, ["ls-files", "--cached", "--others", "--exclude-standard"])
  )
    .split("\n")
    .filter(sourcePath)
  return files.flatMap((path) => {
    let text
    try {
      text = ref ? git(root, ["show", `${ref}:${path}`]) : readFileSync(resolve(root, path), "utf8")
    } catch (error) {
      if (!ref && error.code === "ENOENT") return []
      throw error
    }
    return scanSource(path, text)
  })
}
export function run(root, { base, update = false, audit = [] } = {}) {
  const current = countFindings(scanTree(root))
  base ||= process.env.STYLE_BASE_REF || git(root, ["merge-base", "HEAD", "origin/main"])
  // Missing or invalid refs fail closed. Bootstrap only when that valid source revision
  // predates the baseline. This gives the first PR a source-derived ceiling, not a free pass.
  git(root, ["rev-parse", "--verify", base])
  let previous
  const baselineExists = git(root, ["ls-tree", "--name-only", base, "--", baselinePath]) === baselinePath
  previous = baselineExists
    ? JSON.parse(git(root, ["show", `${base}:${baselinePath}`]))
    : countFindings(scanTree(root, base))
  if (previous.version !== 1 || !previous.files) throw new Error("invalid base style baseline")
  if (!existsSync(resolve(root, baselinePath)) && !update) throw new Error("missing style baseline")
  const baseline = existsSync(resolve(root, baselinePath))
    ? JSON.parse(readFileSync(resolve(root, baselinePath), "utf8"))
    : { version: 1, files: {} }
  if (baseline.version !== 1 || !baseline.files) throw new Error("invalid style baseline")
  const ceiling = relocationCeiling(root, base, previous, { scanSource, relocationFindings }, audit)
  const errors = [...differences(current, ceiling, "base"), ...differences(baseline, ceiling, "base baseline")]
  if (update) {
    if (errors.length) throw new Error(errors.join("\n"))
    writeFileSync(resolve(root, baselinePath), `${JSON.stringify(current, null, 2)}\n`)
    return { files: Object.keys(current.files).length, findings: scanTree(root).length }
  }
  errors.push(...differences(current, baseline, "committed baseline"))
  // Equality forces cleanup to burn the allowance in the same PR. An unused allowance
  // cannot silently permit a future regression (including after deleting a file).
  errors.push(...differences(baseline, current, "current source; run npm run style:update to remove stale debt"))
  if (errors.length) throw new Error([...new Set(errors)].join("\n"))
  return { files: Object.keys(current.files).length, findings: scanTree(root).length }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes("--relocation-audit") && process.argv.includes("--update"))
      throw new Error("--relocation-audit is read-only; cannot combine with --update")
    const i = process.argv.indexOf("--base")
    const audit = []
    const result = run(process.cwd(), {
      audit,
      base: i < 0 ? undefined : process.argv[i + 1],
      update: process.argv.includes("--update"),
    })
    if (process.argv.includes("--relocation-audit")) console.log(JSON.stringify({ occurrences: audit }, null, 2))
    else console.log(`style-check: passed (${result.findings} existing findings in ${result.files} files; no new debt)`)
  } catch (error) {
    console.error(`style-check: ${error.message}`)
    process.exitCode = 1
  }
}
