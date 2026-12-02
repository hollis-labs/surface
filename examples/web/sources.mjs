// Development integration configuration, owned by this consumer, not the Surface SDK.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

export const root = resolve(import.meta.dirname, "../..")
export const examples = join(root, "examples")
export const collectionModule = "github.com/hollis-labs/manifold-modules"
export function collectionDirectory() {
  const directory = execFileSync("go", ["list", "-m", "-f", "{{.Dir}}", collectionModule], {
    cwd: examples,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim()
  if (!directory) throw Error("Collection sources unavailable: run the examples harness after installing released pins")
  return directory
}
export function aliases() {
  return {
    "@": join(root, "web/src"),
    "@collection": join(collectionDirectory(), "modules"),
    "@hollis-labs/surface-page/sdk": join(root, "web/src/sdk/index.ts"),
    ...Object.fromEntries(
      ["cards", "chat", "genui", "theme"].map((name) => [
        `@hollis-labs/surface-${name}`,
        join(root, `packages/${name}/src/index.ts`),
      ]),
    ),
  }
}
// esbuild fixtures do not have Vite's resolve.dedupe. External Go-cache sources
// must share the harness renderer's React, even if their ancestors have node_modules.
export function browserFixtureAliases() {
  return {
    ...aliases(),
    react: join(root, "node_modules/react"),
    "react-dom": join(root, "node_modules/react-dom"),
    // A directory alias bypasses package export conditions for this subpath.
    "react-dom/server": join(root, "node_modules/react-dom/server.browser.js"),
  }
}
export function demoSources(app = "demo") {
  // The generated composition is the sole list of selected web entries.
  const generated = readFileSync(join(examples, `web/src/generated/${app}.ts`), "utf8")
  return Object.fromEntries(
    [...generated.matchAll(/from "(@demo\/([a-z0-9-]+))"/g)].map(([, specifier, id]) => [
      specifier,
      { goModule: collectionModule, path: `modules/${id}/web/index.tsx` },
    ]),
  )
}
