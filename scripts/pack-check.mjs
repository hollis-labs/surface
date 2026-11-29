#!/usr/bin/env node
// Build and pack every published package, install the tarballs into an empty directory, and check
// that what an app would get works there: the behaviour packages import under plain Node, and the
// page bundles with its `@/components/ui/*` imports pointed at installed components (this repo's).
// Nothing is published. Usage: node scripts/pack-check.mjs [--keep]
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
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
  alias: { "@": join(root, "web/src") },
  nodePaths: [join(dir, "node_modules"), join(root, "node_modules")],
  loader: { ".css": "empty" },
  logLevel: "error",
})
console.log("@hollis-labs/surface-page: bundles (index, sdk, gallery) against installed components")

// Exercise the published Vite plugin from the tarball in a clean consumer. Its
// evidence must hash the CSS actually consumed, not a locally rewritten lock hash.
const { surfacePage } = await import(join(dir, "node_modules/@hollis-labs/surface-page/vite.js"))
const { build: viteBuild } = await import(join(root, "node_modules/vite/dist/node/index.js"))
mkdirSync(join(dir, "src/components"), { recursive: true })
const themeFile = join(dir, "src/components/surface.css")
const theme = "/* installed consumer theme fixture */\nbody { color: rebeccapurple; }\n"
writeFileSync(themeFile, theme)
writeFileSync(join(dir, "plugin-entry.js"), 'import "./src/components/surface.css"; console.log("consumer")\n')
const pluginBuild = () => viteBuild({
  configFile: false,
  root: dir,
  plugins: [surfacePage()],
  resolve: { alias: { "@": join(dir, "src") } },
  build: { outDir: join(dir, "plugin-dist"), rollupOptions: { input: join(dir, "plugin-entry.js") } },
  logLevel: "error",
})
await pluginBuild()
const evidence = JSON.parse(readFileSync(join(dir, "plugin-dist/surface-build.json"), "utf8"))
const pageVersion = JSON.parse(readFileSync(join(dir, "node_modules/@hollis-labs/surface-page/package.json"), "utf8")).version
if (evidence.surface_version !== pageVersion || evidence.theme_sha256 !== createHash("sha256").update(theme).digest("hex"))
  throw new Error("published Vite plugin emitted incorrect consumer evidence")
writeFileSync(join(dir, "plugin-entry.js"), 'console.log("theme omitted")\n')
let rejected = false
try { await pluginBuild() } catch (error) {
  if (!String(error).includes("not consumed")) throw error
  rejected = true
}
if (!rejected) throw new Error("published plugin blessed an unconsumed theme")
console.log("@hollis-labs/surface-page/vite: packaged consumer evidence and unconsumed-theme negative pass")

try {
  execFileSync(join(dir, "node_modules/.bin/surface-ui"), ["status"], { cwd: dir, stdio: "pipe" })
} catch (e) {
  // No lock in an empty directory: the bin ran and said so.
  if (!String(e.stderr ?? e.message).includes("ui.lock.json") && e.status !== 1) throw e
}
console.log("@hollis-labs/surface-ui: the surface-ui bin runs")
console.log(`ok: ${dir}`)
if (!process.argv.includes("--keep")) rmSync(dir, { recursive: true, force: true })
