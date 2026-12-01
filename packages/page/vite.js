// surfacePage(): the Vite settings an app needs to build with @hollis-labs/surface-page.
//
//   import { surfacePage } from "@hollis-labs/surface-page/vite"
//   export default defineConfig({ plugins: [tailwindcss(), surfacePage()], resolve: { alias: { "@": "src" } } })
//
// The page imports the app's own registry components (@/components/ui/*), so Vite must not
// pre-bundle it (that would put a second copy of those components inside the bundle). An excluded
// package's own imports are then pre-bundled here instead.
//
// Surface's own modules in an app outside the Surface repository: `surface generate` writes
// "@surface/modules/<id>" for their views. This plugin finds the Surface Go module the app
// requires (`go list -m`), resolves the specifier to modules/<id>/web/index.tsx there, and
// resolves those files' imports (react, @hollis-labs/*, lucide-react, ...) from the app, since
// the Go module cache has no node_modules. "@/..." already goes to the app's src (the alias above),
// so the modules draw with the app's registry components, as the page does.
//
// Tailwind must also see the classes those views use: this plugin writes
// <root>/src/generated/surface-modules.css with an @source line for the Surface modules on this
// machine. Import it from the app's CSS (`@import "./generated/surface-modules.css";`) and keep it
// out of git: the path differs per machine. Without Surface modules it is an empty comment.
// moduleSources maps explicit web specifiers to other Go modules or local source directories;
// those sources get the same app-owned dependency resolution, Tailwind scan and dev-server access.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { isCSSRequest, preprocessCSS } from "vite"

const SPECIFIER = "@surface/modules/"
const SURFACE_MODULE = "github.com/hollis-labs/surface"

function inside(directory, file) {
  const path = relative(directory, file)
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

/** The directory holding the app's go.mod, walking up from dir. */
function goRoot(dir) {
  let d = resolve(dir)
  for (;;) {
    if (existsSync(join(d, "go.mod"))) return d
    const up = dirname(d)
    if (up === d) return null
    d = up
  }
}

/** @returns {import("vite").Plugin} */
export function surfacePage({ theme, moduleSources = {} } = {}) {
  let surfaceDir = null
  let appRoot = null
  let themeFile = null
  let resolvedConfig = null
  const entries = new Map()
  const sourceRoots = new Set()
  const resolveSources = () => {
    entries.clear()
    sourceRoots.clear()
    for (const [specifier, source] of Object.entries(moduleSources)) {
      if (!specifier.startsWith("@") || specifier.startsWith("@/")) {
        throw new Error(`surface-page: module source ${specifier}: use a scoped package specifier`)
      }
      if (Boolean(source.directory) === Boolean(source.goModule)) {
        throw new Error(`surface-page: ${specifier}: supply exactly one of directory or goModule`)
      }
      let directory
      if (source.goModule) {
        const root = goRoot(appRoot)
        if (!root) throw new Error(`surface-page: ${specifier}: no go.mod above the Vite root`)
        const list = () =>
          execFileSync("go", ["list", "-m", "-f", "{{.Dir}}", source.goModule], {
            cwd: root,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
          }).trim()
        directory = list()
        if (!directory) {
          execFileSync("go", ["mod", "download", source.goModule], { cwd: root, stdio: "pipe" })
          directory = list()
        }
        if (!directory) throw new Error(`surface-page: ${specifier}: ${source.goModule} has no source directory`)
      } else {
        directory = resolve(appRoot, source.directory)
      }
      const entry = resolve(directory, source.path ?? "web/index.tsx")
      if (!inside(directory, entry) || !existsSync(entry)) {
        throw new Error(
          `surface-page: ${specifier}: missing entry or path outside its source directory: ${source.path ?? "web/index.tsx"}`,
        )
      }
      // Pin explicit sources to their real paths. Vite normally realpaths relative child
      // imports, so retaining a symlink root would lose app dependency resolution there.
      // Check both lexical and real containment: an entry symlink must not escape the root.
      const realDirectory = realpathSync(directory)
      const realEntry = realpathSync(entry)
      if (!inside(realDirectory, realEntry)) {
        throw new Error(
          `surface-page: ${specifier}: path outside its source directory: ${source.path ?? "web/index.tsx"}`,
        )
      }
      entries.set(specifier, realEntry)
      sourceRoots.add(realDirectory)
    }
  }
  const findSurface = () => {
    if (surfaceDir !== null) return surfaceDir
    const root = goRoot(appRoot ?? process.cwd())
    surfaceDir = ""
    if (!root) return surfaceDir
    const list = () =>
      execFileSync("go", ["list", "-m", "-f", "{{.Dir}}", SURFACE_MODULE], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim()
    try {
      surfaceDir = list()
      if (!surfaceDir) {
        // Required but not downloaded yet (a fresh CI checkout).
        execFileSync("go", ["mod", "download", SURFACE_MODULE], { cwd: root, stdio: "ignore" })
        surfaceDir = list()
      }
    } catch {
      surfaceDir = ""
    }
    return surfaceDir
  }
  return {
    name: "surface-page",
    enforce: "pre",
    config(config) {
      appRoot = config.root ? resolve(config.root) : process.cwd()
      resolveSources()
      const dir = findSurface()
      const css = join(appRoot, "src", "generated", "surface-modules.css")
      const sources = new Set([...sourceRoots, ...(dir ? [join(dir, "modules")] : [])])
      const body =
        "/* Written by surfacePage(); do not commit (the paths are this machine's). */\n" +
        [...sources].map((path) => `@source ${JSON.stringify(path.replaceAll("\\", "/"))};\n`).join("")
      if (!existsSync(css) || readFileSync(css, "utf8") !== body) {
        mkdirSync(dirname(css), { recursive: true })
        writeFileSync(css, body)
      }
      return {
        optimizeDeps: {
          exclude: ["@hollis-labs/surface-page"],
          // What the page imports, pre-bundled for it (genui reaches ajv's CommonJS runtime).
          include: [
            "react",
            "react/jsx-runtime",
            "react-dom",
            "react-dom/client",
            "lucide-react",
            ...["surface-chat", "surface-cards", "surface-genui", "ade-core"].map(
              (p) => `@hollis-labs/surface-page > @hollis-labs/${p}`,
            ),
          ],
        },
        resolve: { dedupe: ["react", "react-dom"] },
        // Surface's modules (outside the app, with no tsconfig of their own beside them) use the
        // automatic JSX runtime, as the page does.
        esbuild: { jsx: "automatic" },
        // The dev server may read the explicitly selected sources and legacy Surface views.
        ...(dir || sourceRoots.size
          ? { server: { fs: { allow: [appRoot, ...sourceRoots, ...(dir ? [dir] : [])] } } }
          : {}),
      }
    },
    configResolved(config) {
      resolvedConfig = config
      appRoot = config.root
      const aliased = config.resolve.alias.some((a) => a.find === "@" || String(a.find) === "/^@\\//")
      if (!aliased) {
        throw new Error(
          'surface-page: the page imports "@/components/ui/*" from the app. Set resolve.alias { "@": "<your src dir>" } in vite.config.',
        )
      }
      const source = config.resolve.alias.find((a) => a.find === "@")?.replacement ?? join(appRoot, "src")
      themeFile = theme ? resolve(appRoot, theme) : join(source, "components", "surface.css")
    },
    // CSS imports can be flattened by Tailwind before becoming bundler modules.
    // Audit actual CSS inputs before those transforms using Vite's own dependency
    // resolver, then keep the result in module metadata (also retained in watch caches).
    // Rolldown, used by Vite 8, does not expose Rollup's getWatchFiles().
    transform: {
      order: "pre",
      async handler(code, id) {
        if (resolvedConfig?.command !== "build" || !isCSSRequest(id) || /[?&](?:raw|url|inline)\b/.test(id)) return null
        let consumed = resolve(id.split("?")[0]) === resolve(themeFile)
        if (!consumed && code.includes("@import")) {
          const { deps } = await preprocessCSS(code, id, resolvedConfig)
          consumed = [...(deps ?? [])].some((file) => resolve(file) === resolve(themeFile))
        }
        return { meta: { surfaceThemeFile: consumed ? themeFile : null } }
      },
    },
    generateBundle() {
      if (!themeFile || !existsSync(themeFile))
        this.error("surface-page: installed theme is missing; sync the registry or set surfacePage({ theme })")
      if (![...this.getModuleIds()].some((id) => this.getModuleInfo(id)?.meta.surfaceThemeFile === themeFile))
        this.error("surface-page: the configured theme was not consumed by this page build")
      const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"))
      this.emitFile({
        type: "asset",
        fileName: "surface-build.json",
        source: `${JSON.stringify({
          surface_version: pkg.version,
          theme_sha256: createHash("sha256").update(readFileSync(themeFile)).digest("hex"),
        })}\n`,
      })
    },
    async resolveId(source, importer, options) {
      if (entries.has(source)) return entries.get(source)
      if (source.startsWith(SPECIFIER)) {
        const dir = findSurface()
        if (!dir) {
          this.error(
            `surface-page: ${source}: cannot find ${SURFACE_MODULE} (go list -m from the app; is it in go.mod?)`,
          )
        }
        const id = source.slice(SPECIFIER.length)
        const entry = join(dir, "modules", id, "web", "index.tsx")
        if (!existsSync(entry)) this.error(`surface-page: ${source}: no ${entry}`)
        return entry
      }
      // External module sources share the app's dependencies and installed registry.
      const dir = findSurface()
      if (
        importer &&
        [dir, ...sourceRoots].some((root) => root && inside(root, importer)) &&
        !source.startsWith(".") &&
        !source.startsWith("/")
      ) {
        if (source.startsWith("@/")) return null // the app's alias handles it
        return this.resolve(source, join(appRoot, "index.html"), { ...options, skipSelf: true })
      }
      return null
    },
  }
}
