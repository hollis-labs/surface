#!/usr/bin/env node
// Build and pack every published package, install the tarballs into an empty directory, and check
// that what an app would get works there: the behaviour packages import under plain Node, and the
// page bundles with its `@/components/ui/*` imports pointed at installed components (this repo's).
// Then, as an app would, it builds a page of one gallery specimen from the installed packages and
// frames it in headless Chrome (checkSpecimenPage below).
// Nothing is published. Usage: node scripts/pack-check.mjs [--keep] [--out <dir for screenshots>]
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { extname, join, normalize, resolve, sep } from "node:path"
import { freePort, openPage, sleep, stopAndRemove } from "./rendered-browser.mjs"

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

// The page's own list of the items it draws with must name every item its outputs import,
// the gallery's too, or `add --for` / `sync` leave an app that shows the gallery unable to
// build (0.28.0 shipped without diff-view on the list). Checked twice: the list against the
// packed dist, then a bundle of index, sdk and gallery built with only those items installed.
{
  const pageDir = join(dir, "node_modules/@hollis-labs/surface-page")
  const listed = new Set(JSON.parse(readFileSync(join(pageDir, "dist/registry-items.json"), "utf8")))
  const imported = new Set()
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name)
      if (e.isDirectory()) walk(f)
      else if (f.endsWith(".js"))
        for (const m of readFileSync(f, "utf8").matchAll(/["']@\/components\/ui\/([\w-]+)["']/g)) imported.add(m[1])
    }
  }
  walk(join(pageDir, "dist"))
  const unlisted = [...imported].filter((i) => !listed.has(i)).sort()
  if (unlisted.length) throw new Error(`@hollis-labs/surface-page imports registry items its registry-items.json does not list: ${unlisted.join(", ")}`)
  run(ui, ["add", "--for", "@hollis-labs/surface-page", "--registry", registry], dir)
  // The components' own packages, as an app installs them with its items.
  const have = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).dependencies ?? {}
  const deps = new Set(readdirSync(registry).filter((name) => name.endsWith(".json"))
    .flatMap((name) => JSON.parse(readFileSync(join(registry, name), "utf8")).dependencies ?? []))
  const need = [...deps].filter((spec) => !have[spec.replace(/(?<=.)@[^/]+$/, "")])
  if (need.length) run("npm", ["install", "--silent", "--no-audit", "--no-fund", "--save-exact", ...need], dir)
  writeFileSync(
    join(dir, "entry-for.js"),
    'import * as page from "@hollis-labs/surface-page"\nimport * as sdk from "@hollis-labs/surface-page/sdk"\nimport * as gallery from "@hollis-labs/surface-page/gallery"\nconsole.log(Object.keys(page).length, Object.keys(sdk).length, Object.keys(gallery).length)\n',
  )
  const { build } = await import(join(root, "node_modules/esbuild/lib/main.js"))
  await build({
    entryPoints: [join(dir, "entry-for.js")],
    bundle: true,
    write: false,
    format: "esm",
    jsx: "automatic",
    alias: { "@": join(dir, "src") },
    nodePaths: [join(dir, "node_modules")],
    loader: { ".css": "empty" },
    logLevel: "error",
  })
  console.log(`@hollis-labs/surface-page: registry-items.json lists all ${imported.size} items its outputs import; index, sdk and gallery bundle with only \`add --for\` installed`)
}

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

await checkSpecimenPage(dir)

try {
  execFileSync(join(dir, "node_modules/.bin/surface-ui"), ["status"], { cwd: dir, stdio: "pipe" })
} catch (e) {
  // No lock in an empty directory: the bin ran and said so.
  if (!String(e.stderr ?? e.message).includes("ui.lock.json") && e.status !== 1) throw e
}
console.log("@hollis-labs/surface-ui: the surface-ui bin runs")
console.log(`ok: ${dir}`)
if (!process.argv.includes("--keep")) rmSync(dir, { recursive: true, force: true })

/**
 * One gallery specimen on a page of its own, built in the scratch app from the installed packages and
 * components the way registry/README.md says, then framed in an iframe by a host page (as a workbench
 * would) in headless Chrome. Checked:
 * - the host reads the catalogue (SPECIMENS) from @hollis-labs/surface-page/gallery;
 * - for a few specimens, at 390 and 1280, in two palettes and both modes: the specimen draws in the
 *   frame (its id present, a size, something in it), at the frame's width, in the palette asked for
 *   (its background) and the mode (the dark class, the colour scheme), the frame is told its height,
 *   and nothing logs an error;
 * - every catalogue entry draws once, at 1280;
 * - controls: an unknown id draws "No such specimen", and an error the frame logs is seen.
 */
async function checkSpecimenPage(dir) {
  const arg = process.argv.indexOf("--out")
  const shots = arg < 0 ? null : resolve(process.argv[arg + 1])
  if (shots) mkdirSync(shots, { recursive: true })
  const chrome =
    process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
  if (!chrome) throw new Error("pack-check: no Chrome for the specimen page check; set CHROME")

  // The app's files: what registry/README.md ("One specimen on its own page") tells an app to write.
  writeFileSync(
    join(dir, "specimen.html"),
    '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>Specimen</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/specimen.ts"></script>\n  </body>\n</html>\n',
  )
  writeFileSync(
    join(dir, "src/specimen.css"),
    '@import "tailwindcss";\n@import "./components/surface.css";\n@source "../node_modules/@hollis-labs/surface-page/dist";\nhtml, body, #root { height: 100%; margin: 0; }\n',
  )
  writeFileSync(
    join(dir, "src/specimen.ts"),
    'import "./specimen.css"\nimport { mountSpecimen } from "@hollis-labs/surface-page/gallery"\n\nmountSpecimen(document.getElementById("root")!)\n',
  )
  // The check's host page: a workbench framing the specimen page and reading the catalogue.
  writeFileSync(
    join(dir, "host.html"),
    `<!doctype html>
<html lang="en">
  <head><meta charset="UTF-8" /><title>Specimen host</title>
    <style>html, body { margin: 0; overflow: hidden; background: #808080; } iframe { display: block; border: 0; width: 100%; height: 200px; }</style>
  </head>
  <body>
    <iframe id="frame" title="specimen"></iframe>
    <script type="module">
      import { GALLERY_PALETTES, SPECIMENS } from "@hollis-labs/surface-page/gallery"
      window.catalogue = SPECIMENS.map((s) => s.id)
      window.palettes = Object.fromEntries(GALLERY_PALETTES.map((p) => [p.id, p.background]))
      window.heights = []
      addEventListener("message", (e) => {
        if (e.data?.source !== "surface-gallery") return
        window.heights.push(e.data)
        document.getElementById("frame").style.height = Math.min(e.data.height, 4000) + "px"
      })
    </script>
  </body>
</html>
`,
  )
  // The app's Vite config, as a program: the plugin, the @ alias, two pages.
  async function buildSpecimenPage() {
    const { build, version } = await import("vite")
    const { default: tailwindcss } = await import("@tailwindcss/vite")
    const { surfacePage } = await import("@hollis-labs/surface-page/vite")
    const { join } = await import("node:path")
    const dir = process.cwd()
    await build({
      configFile: false,
      root: dir,
      base: "./",
      plugins: [tailwindcss(), surfacePage()],
      resolve: { alias: { "@": join(dir, "src") } },
      build: {
        outDir: join(dir, "specimen-dist"),
        emptyOutDir: true,
        chunkSizeWarningLimit: 8000,
        rollupOptions: { input: { specimen: join(dir, "specimen.html"), host: join(dir, "host.html") } },
      },
      logLevel: "error",
    })
    console.log(`Vite ${version}: the specimen page builds from the installed packages`)
  }
  writeFileSync(join(dir, "specimen-build.mjs"), `(${buildSpecimenPage.toString()})()\n`)
  console.log(run("node", ["specimen-build.mjs"], dir).trim())

  const dist = join(dir, "specimen-dist")
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" }
  const server = createServer((req, res) => {
    const path = normalize(join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname)))
    if (!path.startsWith(dist + sep) || !existsSync(path)) return res.writeHead(404).end()
    res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(readFileSync(path))
  })
  const port = await freePort()
  await new Promise((r) => server.listen(port, "127.0.0.1", r))
  const base = `http://127.0.0.1:${port}`
  const cdp = await freePort()
  const temp = mkdtempSync(join(tmpdir(), "surface-pack-chrome-"))
  const browser = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      ...(process.getuid?.() === 0 || process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
      `--remote-debugging-port=${cdp}`,
      `--user-data-dir=${join(temp, "chrome")}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  )
  const errors = []
  const failures = []
  const fail = (what, detail) => failures.push(`${what}: ${JSON.stringify(detail)}`)
  let page
  try {
    page = await openPage(cdp, {
      onEvent(method, params) {
        if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text)
        if (method === "Runtime.consoleAPICalled" && params.type === "error")
          errors.push(params.args.map((a) => a.value ?? a.description ?? "").join(" "))
        if (method === "Log.entryAdded" && params.entry.level === "error") errors.push(`${params.entry.text} ${params.entry.url ?? ""}`)
      },
    })
    for (const domain of ["Page", "Runtime", "Log"]) await page.send(`${domain}.enable`)
    const ev = (s) => page.evaluate(s)
    const until = async (s, tries = 200) => {
      for (let i = 0; i < tries; i++) {
        if (await ev(s)) return true
        await sleep(50)
      }
      return false
    }
    const viewport = (width, height = 900) =>
      page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })
    await viewport(1280)
    await page.send("Page.navigate", { url: `${base}/host.html` })
    if (!(await until("Array.isArray(window.catalogue)"))) throw new Error("pack-check: the host page did not read SPECIMENS")
    const catalogue = await ev("window.catalogue")
    const palettes = await ev("window.palettes")
    const { SPECIMENS } = await import(join(root, "web/src/gallery/catalogue.ts"))
    if (catalogue.length !== SPECIMENS.length) fail("the published catalogue is this repository's", [catalogue.length, SPECIMENS.length])

    const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(", ")})`
    /** Frame one specimen and measure it, from the host. */
    const frame = async (id, palette, theme) => {
      errors.length = 0
      await ev(`window.heights = []; document.getElementById("frame").style.height = "200px"; true`)
      const query = new URLSearchParams({ specimen: id, palette, ...(theme ? { theme } : {}) })
      await ev(`document.getElementById("frame").src = ${JSON.stringify(`specimen.html?${query}`)}; true`)
      const sel = `[data-gallery-specimen="${id}"]`
      const drawn = await until(
        `(()=>{const d=document.getElementById("frame").contentDocument; const e=d?.querySelector('${sel}'); return !!e && e.getBoundingClientRect().height>0 && window.heights.length>0})()`,
      )
      await sleep(150)
      const got = await ev(`(()=>{const f=document.getElementById("frame"), d=f.contentDocument, w=f.contentWindow
        const e=d.querySelector('${sel}'), v=d.querySelector('[data-gallery-specimen-view]'), html=d.documentElement
        const r=e?.getBoundingClientRect()
        return {frameWidth:f.clientWidth, frameHeight:f.clientHeight, width:r?.width??0, height:r?.height??0,
          text:e?.innerText.trim().length??0, nodes:e?.querySelectorAll('*').length??0,
          others:d.querySelectorAll('[data-gallery-specimen]').length, missing:!!d.querySelector('[data-gallery-specimen-missing]'),
          overflow:(v?.scrollWidth??0)-(v?.clientWidth??0),
          palette:html.dataset.palette, background:w.getComputedStyle(v).backgroundColor,
          dark:html.classList.contains('dark'), scheme:w.getComputedStyle(html).colorScheme,
          heights:window.heights.map((h)=>h.height), told:window.heights.at(-1)?.specimen}})()`)
      return { drawn, got, errors: [...errors] }
    }

    // A few specimens at both widths, in two palettes and both modes.
    const MATRIX = ["controls/button-outline", "display/diff-view", "cards/card-approval-open", "overlays/dialog-body"]
    let framed = 0
    for (const width of [390, 1280])
      for (const palette of ["blade-runner", "audit-light"])
        for (const theme of ["dark", "light"])
          for (const id of MATRIX) {
            await viewport(width)
            const { drawn, got, errors: logged } = await frame(id, palette, theme)
            const where = `${id} at ${width}, ${palette}, ${theme}`
            framed++
            if (!drawn || !(got.text > 0 || got.nodes > 0)) fail(`${where}: draws`, got)
            if (got.others !== 1 || got.missing) fail(`${where}: alone`, got)
            if (got.frameWidth !== width || got.width > width) fail(`${where}: at the frame's width`, got)
            if (got.palette !== palette || got.background !== rgb(palettes[palette])) fail(`${where}: palette`, got)
            if (got.dark !== (theme === "dark") || got.scheme !== theme) fail(`${where}: mode`, got)
            if (got.told !== id || !got.heights.length) fail(`${where}: height message`, got)
            if (logged.length) fail(`${where}: console errors`, logged)
            if (shots) {
              // The frame at the height it was told, whole.
              await viewport(width, Math.max(200, Math.min(got.frameHeight, 3000)))
              await sleep(100)
              const shot = await page.send("Page.captureScreenshot", { format: "png" })
              writeFileSync(join(shots, `${id.replace("/", "--")}.${width}.${palette}.${theme}.png`), Buffer.from(shot.data, "base64"))
            }
          }

    // Every specimen once.
    await viewport(1280)
    for (const id of catalogue) {
      const { drawn, got, errors: logged } = await frame(id, "blade-runner")
      framed++
      if (!drawn || !(got.text > 0 || got.nodes > 0) || got.others !== 1) fail(`${id}: draws alone`, got)
      if (got.dark !== true) fail(`${id}: follows the palette's mode`, got)
      if (logged.length) fail(`${id}: console errors`, logged)
    }

    // Controls: an unknown id, and an error the frame logs.
    errors.length = 0
    await ev(`document.getElementById("frame").src = "specimen.html?specimen=nowhere%2Fnothing"; true`)
    if (!(await until(`!!document.getElementById("frame").contentDocument?.querySelector('[data-gallery-specimen-missing="nowhere/nothing"]')`)))
      fail("an unknown id draws 'No such specimen'", null)
    await ev(`document.getElementById("frame").contentWindow.console.error("pack-check control"); true`)
    await sleep(100)
    if (!errors.some((e) => e.includes("pack-check control"))) fail("an error logged in the frame is seen (control)", errors)
    if (failures.length) throw new Error(`pack-check: the specimen page:\n  ${failures.join("\n  ")}`)
    console.log(
      `@hollis-labs/surface-page/gallery: a page of one specimen, built in the app, framed ${framed} times (390 and 1280, two palettes, both modes; all ${catalogue.length} specimens)`,
    )
  } finally {
    page?.close()
    server.close()
    await stopAndRemove([browser], temp)
  }
}
