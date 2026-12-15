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

test("stopAndRemove stops a detached process's whole group, so nothing writes into the directory afterwards", async () => {
  const { mkdtempSync, existsSync } = await import("node:fs")
  const { spawn } = await import("node:child_process")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { stopAndRemove, sleep } = await import("./rendered-browser.mjs")
  const dir = mkdtempSync(join(tmpdir(), "surface-stop-"))
  const profile = join(dir, "Default")
  // Like Chrome: the main process exits at once on SIGTERM, while a helper it started goes on
  // writing the profile.
  const helper = `const fs=require("fs"),p=require("path");const d=${JSON.stringify(profile)};let n=0;setInterval(()=>{try{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(p.join(d,"f"+(n++)),"x")}catch{}},5)`
  const main = `const {spawn}=require("child_process");spawn(process.execPath,["-e",${JSON.stringify(helper)}],{stdio:"ignore"});process.on("SIGTERM",()=>process.exit(0));console.log("ready");setInterval(()=>{},1000)`
  const browser = spawn(process.execPath, ["-e", main], { stdio: ["ignore", "pipe", "ignore"], detached: true })
  await new Promise((r) => browser.stdout.once("data", r))
  await sleep(100)
  await stopAndRemove([browser, undefined], dir)
  await sleep(300)
  assert.notEqual(browser.exitCode ?? browser.signalCode, null, "the main process has exited")
  assert.equal(existsSync(dir), false, "the directory is gone and nothing wrote it back")
})

test("stopAndRemove also kills a process that left the group but names the check's directory", { skip: process.platform !== "linux" }, async () => {
  const { mkdtempSync, existsSync } = await import("node:fs")
  const { spawn } = await import("node:child_process")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { stopAndRemove, sleep } = await import("./rendered-browser.mjs")
  const dir = mkdtempSync(join(tmpdir(), "surface-escape-"))
  // Like a Chrome process that moved to its own session: the group kill cannot reach it. Not
  // started detached, so setsid execs in place (a group leader would fork) and c.pid is it.
  const main = `const {spawn}=require("child_process");const c=spawn("setsid",[process.execPath,"-e","setInterval(()=>{},1000)",${JSON.stringify(join(dir, "profile"))}],{stdio:"ignore"});c.unref();console.log(c.pid);setInterval(()=>{},1000)`
  const browser = spawn(process.execPath, ["-e", main], { stdio: ["ignore", "pipe", "ignore"], detached: true })
  const escaped = Number(String(await new Promise((r) => browser.stdout.once("data", r))).trim())
  await sleep(200)
  await stopAndRemove([browser], dir)
  await sleep(200)
  let alive = true
  try {
    process.kill(escaped, 0)
  } catch {
    alive = false
  }
  assert.equal(alive, false, "the process that left the group is gone")
  assert.equal(existsSync(dir), false, "the directory is gone")
})

test("navigate waits for the page to load, and returns at once for a fragment change", async (t) => {
  const { existsSync, mkdtempSync } = await import("node:fs")
  const { spawn } = await import("node:child_process")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { stopAndRemove } = await import("./rendered-browser.mjs")
  const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
  if (!chrome) return t.skip("no Chrome")
  // The page's load event waits for an image the server answers after 800 ms.
  const port = await freePort()
  const server = createServer((req, res) => {
    if (req.url.startsWith("/slow.png")) return setTimeout(() => res.end(), 800)
    res.setHeader("Content-Type", "text/html")
    res.end('<!doctype html><title>t</title><img src="/slow.png">')
  })
  await new Promise((r) => server.listen(port, "127.0.0.1", r))
  const cdp = await freePort()
  const dir = mkdtempSync(join(tmpdir(), "surface-nav-"))
  const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(dir, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
  try {
    const page = await openPage(cdp)
    await page.send("Page.enable")
    const started = Date.now()
    await page.navigate(`http://127.0.0.1:${port}/`)
    assert.ok(Date.now() - started >= 700, "returned before the load event")
    assert.equal(await page.evaluate("document.readyState"), "complete")
    const hashed = Date.now()
    await page.navigate(`http://127.0.0.1:${port}/#section`)
    assert.ok(Date.now() - hashed < 2000, "a fragment change waited for a load event")
    assert.equal(await page.evaluate("location.hash"), "#section")
    page.close()
  } finally {
    server.close()
    await stopAndRemove([browser], dir)
  }
})

test("measure reports clipped text, but not screen-reader-only text or a clip that fades under a mask", async (t) => {
  const { existsSync, mkdtempSync } = await import("node:fs")
  const { spawn } = await import("node:child_process")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { stopAndRemove, measure } = await import("./rendered-browser.mjs")
  const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
  if (!chrome) return t.skip("no Chrome")
  const cdp = await freePort()
  const dir = mkdtempSync(join(tmpdir(), "surface-measure-"))
  const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(dir, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
  try {
    const page = await openPage(cdp)
    await page.send("Page.enable")
    const run = async (html) => {
      await page.evaluate(`document.body.innerHTML=${JSON.stringify(`<main id="m">${html}</main>`)};1`)
      return page.evaluate(`(${measure.toString()})('#m')`)
    }
    const long = "word ".repeat(80)
    const clipped = await run(`<div style="width:120px;height:20px;overflow:hidden">${long}</div>`)
    assert.equal(clipped.issues["clipped-text:div"], 1, "ordinary clipped text is reported")
    const srOnly = await run(
      '<div><span style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Before:</span>x</div>',
    )
    assert.equal(srOnly.issues["clipped-text:span"], undefined, "screen-reader-only text is not clipped text")
    const faded = await run(`<div style="width:120px;height:20px;overflow:hidden;mask-image:linear-gradient(black 70%,transparent)">${long}</div>`)
    assert.equal(faded.issues["clipped-text:div"], undefined, "a clip that fades under a mask is deliberate")
    page.close()
  } finally {
    await stopAndRemove([browser], dir)
  }
})
