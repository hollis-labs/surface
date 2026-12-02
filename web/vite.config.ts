import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

// Core-only development shell. The full demo belongs to examples/web.
const root = import.meta.dirname
const generated = resolve(root, "src/core-app.ts")
const outDir = process.env.SURFACE_OUT ?? resolve(root, "dist")
const api = process.env.SURFACE_API ?? "http://127.0.0.1:8190"

export default defineConfig({
  root,
  base: "/",
  plugins: [
    tailwindcss(),
    {
      name: "surface-build-evidence",
      generateBundle() {
        const pkg = JSON.parse(readFileSync(resolve(root, "../packages/page/package.json"), "utf8"))
        const theme = readFileSync(resolve(root, "../registry/theme/surface.css"))
        this.emitFile({
          type: "asset",
          fileName: "surface-build.json",
          source: `${JSON.stringify({
            surface_version: pkg.version,
            theme_sha256: createHash("sha256").update(theme).digest("hex"),
          })}\n`,
        })
      },
    },
    {
      // emptyOutDir removes dist/.gitkeep, which the Go embed needs to compile when unbuilt.
      name: "keep-gitkeep",
      closeBundle() {
        writeFileSync(resolve(outDir, ".gitkeep"), "")
      },
    },
  ],
  resolve: {
    alias: {
      "@": resolve(root, "src"),
      "@hollis-labs/surface-page/sdk": resolve(root, "src/sdk/index.ts"),
      "@hollis-labs/surface-theme": resolve(root, "../packages/theme/src/index.ts"),
      "@hollis-labs/surface-chat": resolve(root, "../packages/chat/src/index.ts"),
      "@hollis-labs/surface-cards": resolve(root, "../packages/cards/src/index.ts"),
      "@hollis-labs/surface-genui": resolve(root, "../packages/genui/src/index.ts"),
      "@surface/app": generated,
    },
    dedupe: ["react", "react-dom"],
  },
  esbuild: { jsx: "automatic" },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: {
    fs: { allow: [resolve(root, "..")] },
    // ws: the Terminal's socket is under /api too.
    proxy: { "/api": { target: api, ws: true }, "/mcp": api },
  },
})
