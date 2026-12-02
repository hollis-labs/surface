import { writeFileSync } from "node:fs"
import { join } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"
import { surfacePage } from "../../packages/page/vite.js"
import { aliases, demoSources, examples, root } from "./sources.mjs"

const app = process.env.SURFACE_APP ?? "demo"
const outDir = process.env.SURFACE_OUT ?? join(examples, app, "webui/dist")
const api = process.env.SURFACE_API ?? "http://127.0.0.1:8190"
export default defineConfig({
  root: join(examples, "web"),
  plugins: [
    surfacePage({ theme: join(root, "registry/theme/surface.css"), moduleSources: demoSources(app) }),
    tailwindcss(),
    {
      // This harness imports SDK sources, so the published page's nested dependency
      // optimizer entries have no installed package to resolve through.
      name: "current-sdk-dependencies",
      configResolved(config) {
        config.optimizeDeps.include = ["react", "react-dom/client", "react/jsx-runtime", "lucide-react"]
      },
    },
    {
      name: "keep-gitkeep",
      closeBundle() {
        writeFileSync(join(outDir, ".gitkeep"), "")
      },
    },
  ],
  resolve: {
    alias: { ...aliases(), "@surface/app": join(examples, `web/src/generated/${app}.ts`) },
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: { noDiscovery: true, include: [] },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: { fs: { allow: [root] }, proxy: { "/api": { target: api, ws: true }, "/mcp": api } },
})
