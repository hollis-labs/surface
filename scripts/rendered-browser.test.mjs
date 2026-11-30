import assert from "node:assert/strict"
import { createServer } from "node:http"
import test from "node:test"
import { CHROME_START_MS, freePort, openPage, waitFor } from "./rendered-browser.mjs"

/** A server that starts answering only after `delay` ms, as a slow Chrome does. */
async function lateServer(delay, body = "[]") {
  const port = await freePort()
  const server = createServer((_, res) => res.end(body))
  const timer = setTimeout(() => server.listen(port, "127.0.0.1"), delay)
  return { port, close: () => (clearTimeout(timer), server.close()) }
}

test("waitFor keeps trying until its deadline, then names the URL and the time", async () => {
  const s = await lateServer(300)
  try {
    await assert.rejects(waitFor(`http://127.0.0.1:${s.port}/`, { timeout: 100, interval: 20 }), /after 100 ms/)
    const r = await waitFor(`http://127.0.0.1:${s.port}/`, { timeout: 2000, interval: 20 })
    assert.equal(r.status, 200)
  } finally {
    s.close()
  }
})

test("openPage waits for a page target, and gives Chrome far longer than 10 seconds to start", async () => {
  assert.ok(CHROME_START_MS >= 30000)
  const s = await lateServer(0, JSON.stringify([{ type: "service_worker" }]))
  try {
    await assert.rejects(openPage(s.port, { timeout: 300 }), /Timed out waiting for .*\/json/)
  } finally {
    s.close()
  }
})

test("stopAndRemove waits for a process that keeps writing after it is told to stop", async () => {
  const { mkdtempSync, existsSync } = await import("node:fs")
  const { spawn } = await import("node:child_process")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { stopAndRemove } = await import("./rendered-browser.mjs")
  const dir = mkdtempSync(join(tmpdir(), "surface-stop-"))
  // Like Chrome: on SIGTERM it goes on writing its profile for a while, then exits.
  const child = spawn(process.execPath, [
    "-e",
    `const fs=require("fs"),p=require("path");const d=${JSON.stringify(join(dir, "Default"))};fs.mkdirSync(d,{recursive:true});let n=0;const w=()=>fs.writeFileSync(p.join(d,"f"+(n++)),"x");const t=setInterval(w,5);process.on("SIGTERM",()=>{setTimeout(()=>{clearInterval(t);process.exit(0)},400)});console.log("ready")`,
  ])
  await new Promise((r) => child.stdout.once("data", r))
  await stopAndRemove([child, undefined], dir)
  assert.notEqual(child.exitCode, null, "the process has exited")
  assert.equal(existsSync(dir), false, "the directory is gone")
})
