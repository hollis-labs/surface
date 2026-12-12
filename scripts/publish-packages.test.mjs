import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import test from "node:test"

const script = fileURLToPath(new URL("./publish-packages.sh", import.meta.url))
const names = ["chat", "cards", "genui", "theme", "page", "ui"]

function run(version, dryRun, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), "surface-publisher-"))
  try {
    const bin = join(root, "bin")
    const log = join(root, "npm.jsonl")
    mkdirSync(bin)
    writeFileSync(log, "")
    // Real package metadata and shell script; npm is replaced so no registry is contacted.
    writeFileSync(join(bin, "npm"), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.PUBLISH_TEST_LOG, JSON.stringify({cwd: process.cwd(), args}) + '\\n');
if (args[0] === 'view') process.exit(process.env.PUBLISH_TEST_EXISTS === '1' ? 0 : 1);
if (args[0] === 'publish') process.exit(Number(process.env.PUBLISH_TEST_FAILURE || 0));
process.exit(99);
`, { mode: 0o755 })
    for (const name of names) {
      const dir = join(root, "packages", name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `@hollis-labs/surface-${name}`, version }))
    }
    const result = spawnSync("bash", [script], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`, PACKAGES: names.join(" "), DRY_RUN: dryRun, PUBLISH_TEST_LOG: log, ...extra },
    })
    const calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
    return { ...result, calls }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

for (const [version, tag] of [["0.26.0-rc.1", "next"], ["0.26.0", "latest"]]) {
  for (const dry of ["true", "false"]) {
    test(`${version}, dry-run=${dry}: all six packages use ${tag} in dependency order`, () => {
      const result = run(version, dry)
      assert.equal(result.status, 0, result.stderr)
      const published = result.calls.filter(({ args }) => args[0] === "publish")
      assert.equal(published.length, 6)
      assert.deepEqual(published.map(({ cwd }) => cwd.split("/").at(-1)), names)
      for (const { args } of published) {
        assert.deepEqual(args, ["publish", "--access", "public", "--tag", tag, ...(dry === "true" ? ["--dry-run"] : [])])
      }
    })
  }
}

for (const dry of ["true", "false"]) {
  test(`a maintenance line, dry-run=${dry}: all six packages use legacy-X.Y, never latest`, () => {
    const result = run("0.28.10", dry, { NPM_DIST_TAG: "legacy-0.28" })
    assert.equal(result.status, 0, result.stderr)
    const published = result.calls.filter(({ args }) => args[0] === "publish")
    assert.equal(published.length, 6)
    for (const { args } of published) {
      assert.deepEqual(args, ["publish", "--access", "public", "--tag", "legacy-0.28", ...(dry === "true" ? ["--dry-run"] : [])])
    }
  })
}

for (const [version, tag] of [["0.28.10", "legacy-0.27"], ["0.28.10", "latest"], ["0.28.10-rc.1", "legacy-0.28"]]) {
  test(`${version} with NPM_DIST_TAG=${tag} is refused before anything is published`, () => {
    const result = run(version, "false", { NPM_DIST_TAG: tag })
    assert.notEqual(result.status, 0)
    assert.equal(result.calls.filter(({ args }) => args[0] === "publish").length, 0)
  })
}

test("published versions are skipped without changing their dist-tags", () => {
  const result = run("0.26.0-rc.1", "false", { PUBLISH_TEST_EXISTS: "1" })
  assert.equal(result.status, 0)
  assert.equal(result.calls.length, 6)
  assert.ok(result.calls.every(({ args }) => args[0] === "view"))
})

test("dry run still checks previously published versions", () => {
  const result = run("0.26.0-rc.1", "true", { PUBLISH_TEST_EXISTS: "1" })
  assert.equal(result.status, 0)
  assert.equal(result.calls.filter(({ args }) => args[0] === "publish").length, 6)
})

test("publication failure stops before the next package", () => {
  const result = run("0.26.0-rc.1", "false", { PUBLISH_TEST_FAILURE: "23" })
  assert.equal(result.status, 23)
  assert.equal(result.calls.filter(({ args }) => args[0] === "publish").length, 1)
})

test("missing mode and malformed version fail before npm", () => {
  for (const [version, mode] of [["0.26.0", ""], ["not-a-version", "false"]]) {
    const result = run(version, mode)
    assert.notEqual(result.status, 0)
    assert.equal(result.calls.length, 0)
  }
})
