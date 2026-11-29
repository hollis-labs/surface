#!/usr/bin/env node
// Build and pack every published package, install the tarballs into an empty directory, and check
// that what an app would get works there: the behaviour packages import under plain Node, and the
// page bundles with its `@/components/ui/*` imports pointed at installed components (this repo's).
// Nothing is published. Usage: node scripts/pack-check.mjs [--keep]
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
// Dependency order: the page needs the behaviour packages and the theme.
const packages = ["chat", "cards", "genui", "theme", "page", "ui"]
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] }).toString()

// One version line: every package carries the same version (scripts/version.mjs).
execFileSync("node", [join(root, "scripts/version.mjs")], { stdio: "inherit" })

const dir = mkdtempSync(join(tmpdir(), "surface-pack-"))
for (const p of packages) {
  const out = run("npm", ["pack", "--silent", "--pack-destination", dir], join(root, "packages", p)).trim().split("\n").at(-1)
  console.log(`packed ${out}`)
}
writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "pack-check", private: true, type: "module" }))
const tarballs = readdirSync(dir).filter((f) => f.endsWith(".tgz")).map((f) => `./${f}`)
const pin = (name) => `${name}@${JSON.parse(run("node", ["-p", `JSON.stringify(require('./package.json').dependencies)`], root))[name]}`
run("npm", ["install", "--silent", "--no-audit", "--no-fund", ...tarballs, pin("react"), pin("react-dom"), pin("lucide-react")], dir)

for (const p of ["chat", "cards", "genui", "theme"]) {
  const n = run("node", ["-e", `import("@hollis-labs/surface-${p}").then((m) => console.log(Object.keys(m).length))`], dir).trim()
  console.log(`@hollis-labs/surface-${p}: imports under Node, ${n} exports`)
}

// Install the optional gallery's complete copy set through the shipped CLI, as an
// app does. The unpublished registry directory is explicit; no root/web copies.
const ui = join(dir, "node_modules/.bin/surface-ui")
const registry = join(root, "registry/r")
run(ui, ["init", "--dir", "src/components/ui", "--registry", registry], dir)
run(ui, ["add", "--all", "--registry", registry], dir)
const installed = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).dependencies ?? {}
const registryDeps = new Set(readdirSync(registry).filter((name) => name.endsWith(".json"))
  .flatMap((name) => JSON.parse(readFileSync(join(registry, name), "utf8")).dependencies ?? []))
const missing = [...registryDeps].filter((spec) => !installed[spec.replace(/(?<=.)@[^/]+$/, "")])
if (missing.length) run("npm", ["install", "--silent", "--no-audit", "--no-fund", "--save-exact", ...missing], dir)
run(ui, ["verify", "--registry", registry], dir)
console.log("@hollis-labs/surface-ui: init, add --all, registry dependencies and verify pass")

// The page is for a bundler: point `@/` where an app's installed components would be.
writeFileSync(
  join(dir, "entry.js"),
  'import * as page from "@hollis-labs/surface-page"\nimport * as sdk from "@hollis-labs/surface-page/sdk"\nimport * as gallery from "@hollis-labs/surface-page/gallery"\nconsole.log(Object.keys(page).length, Object.keys(sdk).length, Object.keys(gallery).length)\n',
)
const { build } = await import(join(root, "node_modules/esbuild/lib/main.js"))
await build({
  entryPoints: [join(dir, "entry.js")],
  bundle: true,
  write: false,
  format: "esm",
  jsx: "automatic",
  alias: { "@": join(dir, "src") },
  nodePaths: [join(dir, "node_modules")],
  loader: { ".css": "empty" },
  logLevel: "error",
})
console.log("@hollis-labs/surface-page: bundles (index, sdk, gallery) against installed components")

// Each run imports the tarball plugin and the selected Vite from a fresh process.
// This avoids a Node module cache silently testing Vite 7 twice after installing 8.
async function checkViteConsumer() {
  const { build, version } = await import("vite")
  const { default: tailwindcss } = await import("@tailwindcss/vite")
  const { surfacePage } = await import("@hollis-labs/surface-page/vite")
  const { createHash } = await import("node:crypto")
  const { readFileSync, writeFileSync, rmSync } = await import("node:fs")
  const { join } = await import("node:path")
  const { default: assert } = await import("node:assert/strict")
  assert.equal(version, process.argv[2])
  const dir = process.cwd()
  const themeFile = join(dir, "src/components/surface.css")
  const installedTheme = readFileSync(themeFile, "utf8")
  const pageVersion = JSON.parse(readFileSync(join(dir, "node_modules/@hollis-labs/surface-page/package.json"), "utf8")).version
  const entry = join(dir, "plugin-entry.js")
  const simpleTheme = "/* installed consumer theme fixture */\nbody { color: rebeccapurple; }\n"
  const pluginBuild = (tailwind = false, extraPlugins = []) => build({
    configFile: false,
    root: dir,
    plugins: [...(tailwind ? [tailwindcss()] : []), surfacePage(), ...extraPlugins],
    resolve: { alias: { "@": join(dir, "src") } },
    build: { outDir: join(dir, "plugin-dist"), rollupOptions: { input: entry } },
    logLevel: "error",
  })
  const positive = async (name, tailwind = false) => {
    await pluginBuild(tailwind)
    const evidence = JSON.parse(readFileSync(join(dir, "plugin-dist/surface-build.json"), "utf8"))
    assert.equal(evidence.surface_version, pageVersion)
    assert.equal(evidence.theme_sha256, createHash("sha256").update(readFileSync(themeFile)).digest("hex"))
    console.log("Vite " + version + ": " + name + " evidence passed")
  }
  const negative = async (name, message, tailwind = false, plugins = []) => {
    await assert.rejects(() => pluginBuild(tailwind, plugins), (error) => String(error).includes(message))
    console.log("Vite " + version + ": " + name + " rejected")
  }
  writeFileSync(themeFile, simpleTheme)
  writeFileSync(entry, 'import "./src/components/surface.css"; console.log("consumer")\n')
  await positive("direct CSS import")
  writeFileSync(join(dir, "consumer.css"), '@import "./src/components/surface.css";\n')
  writeFileSync(entry, 'import "./consumer.css"; console.log("consumer")\n')
  await positive("transitive CSS import")
  writeFileSync(themeFile, installedTheme)
  writeFileSync(join(dir, "consumer.css"), '@import "tailwindcss";\n@import "./src/components/surface.css";\n')
  await positive("Tailwind-flattened installed theme", true)
  writeFileSync(entry, 'console.log("theme omitted")\n')
  await negative("existing but unconsumed theme", "not consumed")
  await negative("unconsumed theme watched by another plugin", "not consumed", false,
    [{ name: "watch-only", buildStart() { this.addWatchFile(themeFile) } }])
  writeFileSync(entry, 'import theme from "./src/components/surface.css?raw"; console.log(theme)\n')
  await negative("raw CSS text without stylesheet consumption", "not consumed")
  writeFileSync(join(dir, "consumer.css"), '/* @import "./src/components/surface.css"; */ body { color: red; }\n')
  writeFileSync(entry, 'import "./consumer.css"; console.log("comment only")\n')
  await negative("commented-out theme import", "not consumed")
  rmSync(themeFile)
  writeFileSync(entry, 'console.log("theme missing")\n')
  await negative("missing installed theme", "installed theme is missing")
  writeFileSync(themeFile, installedTheme)
}
writeFileSync(join(dir, "plugin-check.mjs"), "(" + checkViteConsumer.toString() + ")()\n")
const devDependencies = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies
for (const version of ["7.3.6", "8.3.8"]) {
  run("npm", ["install", "--silent", "--no-audit", "--no-fund", "--save-dev", "vite@" + version,
    "@tailwindcss/vite@" + devDependencies["@tailwindcss/vite"], "tailwindcss@" + devDependencies.tailwindcss], dir)
  console.log(run("node", ["plugin-check.mjs", version], dir).trim())
}

try {
  execFileSync(join(dir, "node_modules/.bin/surface-ui"), ["status"], { cwd: dir, stdio: "pipe" })
} catch (e) {
  // No lock in an empty directory: the bin ran and said so.
  if (!String(e.stderr ?? e.message).includes("ui.lock.json") && e.status !== 1) throw e
}
console.log("@hollis-labs/surface-ui: the surface-ui bin runs")
console.log(`ok: ${dir}`)
if (!process.argv.includes("--keep")) rmSync(dir, { recursive: true, force: true })
