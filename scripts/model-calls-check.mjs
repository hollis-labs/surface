#!/usr/bin/env node
// Every model call goes through Nanite; the exceptions are listed in docs/model-calls.md.
// Fails when a non-test Go file matches a pattern below and is not in that doc's allowlist block,
// and when an allowlisted file has no match any more. Usage: node scripts/model-calls-check.mjs [root]
import { readFileSync, readdirSync } from "node:fs"
import { join, relative, resolve, sep } from "node:path"

export const PATTERNS = ["decide.NewJEVClient", "Agent().Gateway("]
const SKIP = new Set([".git", "node_modules", "vendor", "testdata"])

export function parseAllowlist(doc) {
  const m = doc.match(/```model-call-allowlist\n([\s\S]*?)```/)
  if (!m) throw new Error("docs/model-calls.md has no model-call-allowlist block")
  return m[1].split("\n").map((l) => l.trim()).filter(Boolean)
}

function* goFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* goFiles(p)
    else if (e.name.endsWith(".go") && !e.name.endsWith("_test.go")) yield p
  }
}

export function check(root, allowlistFile = join(root, "docs/model-calls.md")) {
  const allow = new Set(parseAllowlist(readFileSync(allowlistFile, "utf8")))
  const problems = []
  const seen = new Set()
  for (const f of goFiles(root)) {
    const rel = relative(root, f).split(sep).join("/")
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      const p = PATTERNS.find((x) => line.includes(x))
      if (!p) return
      seen.add(rel)
      if (!allow.has(rel)) problems.push(`${rel}:${i + 1}: ${p} is not an allowed model call; go through Nanite or list it in docs/model-calls.md`)
    })
  }
  for (const a of allow) {
    if (!seen.has(a)) problems.push(`${a}: listed in docs/model-calls.md but has no match for ${PATTERNS.join(" or ")}; remove the stale entry`)
  }
  return problems
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = check(resolve(process.argv[2] ?? join(import.meta.dirname, "..")))
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  console.log("model calls: every match is on the allowlist")
}
