// Runtime composition check: every served menu view remains reachable after extraction.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { freePort, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"
import { root } from "../web/sources.mjs"

const data = mkdtempSync(join(tmpdir(), "surface-demo-menu-"))
const bundle = mkdtempSync(join(root, "node_modules/.demo-menu-"))
let app
try {
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  app = spawn(join(root, "bin/demo"), [], {
    cwd: root,
    env: { ...process.env, DEMO_ADDR: `127.0.0.1:${port}`, DEMO_DATA_DIR: join(data, "data"), XDG_CONFIG_HOME: join(data, "config") },
    stdio: "ignore", detached: true,
  })
  await waitFor(`${base}/readyz`)
  const { views } = await (await fetch(`${base}/api/app`)).json()
  const outfile = join(bundle, "menu.mjs")
  await build({
    stdin: { contents: 'export { demoMenu } from "./examples/web/src/demo-menu.ts"; export { resolveMenu } from "./web/src/desk/appMenu.ts";', resolveDir: root, loader: "ts" },
    outfile, bundle: true, format: "esm", platform: "node", packages: "external",
  })
  const { demoMenu, resolveMenu } = await import(pathToFileURL(outfile).href)
  for (const devMode of [false, true]) {
    const model = resolveMenu({ views, meta: { home: null, menu: demoMenu, devOnly: [] }, devMode,
      defaults: { groups: [], placement: {}, pins: [], fallbackGroup: "workspace", fallbackOrder: 90 } })
    const reachable = new Set([...model.items.filter(item => !item.hidden).map(item => item.viewId), ...model.pins.map(pin => pin.view)])
    for (const view of views.filter(view => view.menu && (devMode || !view.dev_only))) {
      assert(reachable.has(view.id), `served menu view ${view.id} must remain reachable (developer mode ${devMode})`)
    }
    for (const view of views.filter(view => !view.menu || (!devMode && view.dev_only))) {
      assert(!reachable.has(view.id), `non-menu/developer-only view ${view.id} must stay hidden`)
    }
  }
  console.log("demo navigation: every served menu view remains reachable; hidden/developer views stay hidden")
} finally {
  await stopAndRemove([app], data)
  rmSync(bundle, { recursive: true, force: true })
}
