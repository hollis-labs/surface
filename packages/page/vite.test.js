import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { build } from "vite"
import { surfacePage } from "./vite.js"

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "surface-sources-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const app = join(root, "app")
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  put("app/package.json", '{"name":"fixture-app","type":"module"}')
  put(
    "app/go.mod",
    "module example.com/app\n\ngo 1.26.0\n\nrequire example.com/reusable v0.0.0\nreplace example.com/reusable => ../reusable\n",
  )
  put("reusable/go.mod", "module example.com/reusable\n\ngo 1.26.0\n")
  put(
    "reusable/notes/web/index.ts",
    'import { value } from "fixture-dep"; import { label } from "@/label"; export const answer = value + label',
  )
  put("app/node_modules/fixture-dep/package.json", '{"name":"fixture-dep","type":"module","exports":"./index.js"}')
  put("app/node_modules/fixture-dep/index.js", 'export const value = "app dependency / "')
  put("app/src/label.ts", 'export const label = "app registry"')
  put("app/src/components/surface.css", ":root { --example: red; }")
  put("app/src/index.ts", 'import "./components/surface.css"; export { answer } from "@example/notes"')
  return { app, root, put }
}

async function buildFixture(app, moduleSources, preserveSymlinks = false) {
  return build({
    configFile: false,
    root: app,
    logLevel: "silent",
    plugins: [surfacePage({ moduleSources })],
    resolve: { alias: { "@": join(app, "src") }, preserveSymlinks },
    build: { write: false, minify: false, lib: { entry: join(app, "src/index.ts"), formats: ["es"] } },
  })
}

for (const location of ["directory", "goModule"]) {
  test(`explicit ${location} sources use the app's packages and registry alias`, async (t) => {
    const { app, root } = fixture(t)
    const source = location === "directory" ? { directory: "../reusable" } : { goModule: "example.com/reusable" }
    const built = await buildFixture(app, { "@example/notes": { ...source, path: "notes/web/index.ts" } })
    const chunk = built[0].output.find((entry) => entry.type === "chunk" && entry.isEntry)
    const module = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString("base64")}`)
    assert.equal(module.answer, "app dependency / app registry")
    const sources = readFileSync(join(app, "src/generated/surface-modules.css"), "utf8")
    assert.ok(sources.includes(JSON.stringify(realpathSync(join(root, "reusable")))))
    assert.ok(built[0].output.some((entry) => entry.fileName === "surface-build.json"))
  })
}

for (const location of ["directory", "goModule"]) {
  for (const preserveSymlinks of [false, true]) {
    test(`symlinked ${location} resolves relative children's app dependencies (preserveSymlinks=${preserveSymlinks})`, async (t) => {
      const { app, root, put } = fixture(t)
      symlinkSync(join(root, "reusable"), join(root, "linked"), "dir")
      put("reusable/notes/web/index.ts", 'export { answer } from "./helper"')
      put(
        "reusable/notes/web/helper.ts",
        'import { value } from "fixture-dep"; import { label } from "@/label"; export const answer = value + label',
      )
      if (location === "goModule") {
        put("app/go.mod", readFileSync(join(app, "go.mod"), "utf8").replace("../reusable", "../linked"))
      }
      const source = location === "directory" ? { directory: "../linked" } : { goModule: "example.com/reusable" }
      const built = await buildFixture(
        app,
        { "@example/notes": { ...source, path: "notes/web/index.ts" } },
        preserveSymlinks,
      )
      const chunk = built[0].output.find((entry) => entry.type === "chunk" && entry.isEntry)
      const module = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString("base64")}`)
      assert.equal(module.answer, "app dependency / app registry")
      const sources = readFileSync(join(app, "src/generated/surface-modules.css"), "utf8")
      assert.ok(sources.includes(JSON.stringify(realpathSync(join(root, "reusable")))))
    })
  }
}

test("explicit entry paths cannot escape the source root through symlinks", async (t) => {
  const { app, root, put } = fixture(t)
  put("reusable-outside/entry.ts", 'export const answer = "outside source root"')
  symlinkSync(join(root, "reusable-outside/entry.ts"), join(root, "reusable/escape.ts"), "file")
  symlinkSync(join(root, "reusable-outside"), join(root, "reusable/escape-dir"), "dir")
  for (const path of ["escape.ts", "escape-dir/entry.ts"]) {
    await assert.rejects(
      buildFixture(app, { "@example/notes": { directory: "../reusable", path } }),
      /path outside its source directory/,
    )
  }
})

test("explicit source errors do not silently fall back to another installed package", async (t) => {
  const { app } = fixture(t)
  for (const source of [
    {},
    { directory: "../reusable", goModule: "example.com/reusable" },
    { directory: "../reusable", path: "missing.ts" },
    { directory: "../reusable", path: "../app/src/label.ts" },
    { goModule: "example.com/not-required" },
  ]) {
    await assert.rejects(buildFixture(app, { "@example/notes": source }))
  }
})

test("legacy-looking specifiers resolve only when explicitly declared", async (t) => {
  const { app, put } = fixture(t)
  put("app/src/index.ts", 'import "./components/surface.css"; export { answer } from "@surface/modules/notes"')
  await assert.rejects(buildFixture(app, {}), /resolve import|unresolved/i)
  const built = await buildFixture(app, {
    "@surface/modules/notes": { goModule: "example.com/reusable", path: "notes/web/index.ts" },
  })
  const chunk = built[0].output.find((entry) => entry.type === "chunk" && entry.isEntry)
  const module = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString("base64")}`)
  assert.equal(module.answer, "app dependency / app registry")
})
