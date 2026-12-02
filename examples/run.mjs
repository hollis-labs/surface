#!/usr/bin/env node
// Isolated integration consumer. Replacements exist only in a disposable modfile.
import { spawn, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { aliases, collectionDirectory, examples, root } from "./web/sources.mjs"

const args = process.argv.slice(2)
const option = args.indexOf("--collection-dir")
const local = option < 0 ? null : resolve(args.splice(option, 2)[1])
const command = args.shift() ?? "build"
const scratch = mkdtempSync(join(tmpdir(), "surface-examples-"))
const modfile = join(scratch, "go.mod")
const rootEnv = { ...process.env, GOWORK: "off" }
const env = { ...rootEnv, GOFLAGS: `${process.env.GOFLAGS ?? ""} -modfile=${modfile} -mod=mod`.trim() }
function run(cmd, argv, cwd = examples, variables = env) {
  const result = spawnSync(cmd, argv, { cwd, env: variables, stdio: "inherit" })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(`${cmd} exited ${result.status ?? result.signal}`)
}
try {
  mkdirSync(join(root, "bin"), { recursive: true })
  // Build in the producer module before using any consumer GOFLAGS.
  run("go", ["build", "-o", join(root, "bin/surface"), "./cmd/surface"], root, rootEnv)
  copyFileSync(join(examples, "go.mod"), modfile)
  if (existsSync(join(examples, "go.sum"))) copyFileSync(join(examples, "go.sum"), join(scratch, "go.sum"))
  if (local) {
    console.error("DEVELOPMENT OVERRIDE: local collection; not released-collection evidence")
    run("go", ["mod", "edit", `-replace=github.com/hollis-labs/manifold-modules=${local}`])
  }
  run("go", ["mod", "edit", `-replace=github.com/hollis-labs/surface=${root}`])
  run(join(root, "bin/surface"), ["generate", "-f", "demo/surface.yaml"])
  run("go", ["mod", "tidy"])
  // JS source resolution helpers and all child Go invocations see the same modfile.
  process.env.GOWORK = env.GOWORK
  process.env.GOFLAGS = env.GOFLAGS
  if (!existsSync(join(root, "node_modules"))) run("npm", ["ci"], root, rootEnv)
  if (command === "build") {
    run("npx", ["vite", "build", "--config", "web/vite.config.ts"])
    run("go", ["build", "-o", join(root, "bin/demo"), "./demo"])
  } else if (command === "dev") {
    // Direct child, so Ctrl-C/termination closes Vite before removing its modfile.
    const child = spawn(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "--config", "web/vite.config.ts", ...args], { cwd: examples, env, stdio: "inherit" })
    let stopping = false
    const interrupt = () => { stopping = true; child.kill("SIGINT") }
    const terminate = () => { stopping = true; child.kill("SIGTERM") }
    process.once("SIGINT", interrupt)
    process.once("SIGTERM", terminate)
    try {
      await new Promise((resolve, reject) => {
        child.once("error", reject)
        child.once("exit", (code, signal) => code === 0 || signal || stopping ? resolve() : reject(Error(`Vite exited ${code}`)))
      })
    } finally {
      process.removeListener("SIGINT", interrupt)
      process.removeListener("SIGTERM", terminate)
    }
  } else if (command === "test") {
    run("node", ["scripts/model-calls-check.mjs"])
    run("go", ["test", "-race", "./..."])
    run("node", ["--import", "./web/register.mjs", "--test", ...globSync("web/src/**/*.test.ts", { cwd: examples })])
  } else if (command === "vet") {
    run("go", ["vet", "./..."])
  } else if (command === "typecheck") {
    // Machine-local paths must never enter a committed tsconfig.
    const config = join(scratch, "tsconfig.json")
    writeFileSync(config, JSON.stringify({
      extends: join(root, "web/tsconfig.json"),
      compilerOptions: { allowJs: true, types: [join(root, "node_modules/vite/client")], typeRoots: [join(root, "node_modules/@types")], paths: {
        "*": [join(root, "node_modules/@types/*"), join(root, "node_modules/*")],
        ...Object.fromEntries(Object.entries(aliases()).map(([key, value]) => [key, [value]])),
        "@/*": [join(root, "web/src/*")],
        "@collection/*": [join(collectionDirectory(), "modules/*")],
        "@demo/*": [join(collectionDirectory(), "modules/*/web/index.tsx")],
        "@surface/app": [join(examples, "web/src/generated/demo.ts")],
      } },
      include: [join(examples, "web/src")], exclude: [join(examples, "web/src/**/*.test.ts")],
    }))
    run("npx", ["tsc", "--noEmit", "-p", config])
  } else if (command === "browser") {
    if (!args.length) throw Error("browser requires a script name and its arguments")
    run("node", [join(examples, "scripts", args[0]), ...args.slice(1)], root)
  } else if (command !== "generate") {
    throw Error(`Unknown harness command: ${command}`)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
