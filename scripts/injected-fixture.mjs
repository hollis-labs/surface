// Bundle real fixture components into an intercepted page. No app or dev server.
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { build } from "esbuild"
import { build as viteBuild } from "vite"
import tailwind from "@tailwindcss/vite"
import { freePort, openPage, stopAndRemove } from "./rendered-browser.mjs"

export async function injectedFixture({ entry, resolveDir, request, onEvent = () => {}, aliases = {}, sources = [] }) {
  const root = resolve(import.meta.dirname, "..")
  const temp = mkdtempSync(join(root, "node_modules/.injected-fixture-"))
  const profile = mkdtempSync(join(tmpdir(), "surface-injected-"))
  const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
  if (!chrome) throw Error("Chrome is required")
  let browser, page
  const errors = []
  const close = async () => { page?.close(); await stopAndRemove([browser], profile); await stopAndRemove([], temp) }
  try {
    const alias = Object.fromEntries(["cards", "chat", "genui", "theme"].map(n => [`@hollis-labs/surface-${n}`, join(root, `packages/${n}/src/index.ts`)]))
    alias["@hollis-labs/surface-page/sdk"] = join(root, "web/src/sdk/index.ts")
    alias["@"] = join(root, "web/src")
    Object.assign(alias, aliases)
    const styles = new Set()
    await build({ nodePaths: [join(root, "node_modules")], plugins: [{ name: "fixture-css", setup(build) { build.onLoad({filter:/\.css$/}, args => { styles.add(args.path); return {contents:"",loader:"js"} }) } }], stdin: { contents: entry, resolveDir, sourcefile: "fixture.tsx", loader: "tsx" }, outfile: join(temp, "fixture.js"), bundle: true, format: "esm", platform: "browser", jsx: "automatic", alias, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"development"', "import.meta.env.DEV": "false" } })
    styles.delete(join(root, "web/src/index.css"))
    writeFileSync(join(temp, "fixture.css"), `@import "${join(root, "web/src/index.css")}";\n${[...styles].map(path=>`@import "${path}";`).join("\n")}\n@source "${join(root, "web/src")}";\n${sources.map(path => `@source ${JSON.stringify(path)};`).join("\n")}\n`)

    await viteBuild({ configFile: false, root: temp, logLevel: "error", plugins: [tailwind()], build: { assetsInlineLimit: (file) => file.endsWith(".woff2") || undefined, outDir: join(temp, "css"), rollupOptions: { input: join(temp, "fixture.css") } } })
    const assets = join(temp, "css/assets")
    const css = readdirSync(assets).filter(n => n.endsWith(".css")).map(n => readFileSync(join(assets, n), "utf8")).join("\n")
    const js = readFileSync(join(temp, "fixture.js"), "utf8")
    const port = await freePort()
    browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { detached: true, stdio: "ignore" })
    page = await openPage(port, { onEvent(method, params) {
      onEvent(method, params)
      if (method !== "Fetch.requestPaused") return
      void (async () => {
        const url = new URL(params.request.url)
        let status = 200, body, type = "application/json"
        if (url.origin !== "http://fixture.test") throw Error(`Unexpected external request: ${url}`)
        if (url.pathname === "/fixture.js") { body = js; type = "text/javascript" }
        else if (url.pathname === "/fixture-events" || url.pathname.startsWith("/api/")) {
          const result = await request(url, { method: params.request.method, body: params.request.postData })
          status = result.status; body = await result.text()
        } else if (url.pathname === "/favicon.ico") { status = 204; body = "" }
        else { type = "text/html"; body = `<!doctype html><html class="dark"><meta charset="utf-8"><style>${css}</style><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>` }
        await page.send("Fetch.fulfillRequest", { requestId: params.requestId, responseCode: status, responseHeaders: [{ name: "Content-Type", value: type }], body: Buffer.from(body).toString("base64") })
      })().catch(async error => { errors.push(String(error)); await page.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" }).catch(() => {}) })
    } })
    await page.send("Page.enable")
    await page.send("Runtime.enable")
    await page.send("Network.enable")
    await page.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] })
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const sources = new Set();
      window.__fixtureEmit = event => {for (const source of sources) source.dispatchEvent(new MessageEvent('surface',{data:JSON.stringify(event)}));};
      window.EventSource = class extends EventTarget {
        constructor() {super();sources.add(this);setTimeout(async()=>{this.onopen?.();const events=await (await fetch('/fixture-events')).json();for(const event of events) window.__fixtureEmit(event);},0);}
        close() {sources.delete(this);}
      };
    }` })
    return { page, errors, base: "http://fixture.test", close, emit: event => page.evaluate(`window.__fixtureEmit?.(${JSON.stringify(event)})`) }
  } catch (error) { await close(); throw error }
}
