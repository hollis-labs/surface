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

/** Runs `fn(page)` on a blank page in a real headless Chrome, or skips the test when there is none. */
async function withBlankPage(t, fn) {
  const { existsSync, mkdtempSync } = await import("node:fs")
  const { spawn } = await import("node:child_process")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { stopAndRemove } = await import("./rendered-browser.mjs")
  const chrome = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync)
  if (!chrome) return t.skip("no Chrome")
  const cdp = await freePort()
  const dir = mkdtempSync(join(tmpdir(), "surface-measure-"))
  const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(dir, "chrome")}`, "about:blank"], { stdio: "ignore", detached: true })
  try {
    const page = await openPage(cdp)
    await page.send("Page.enable")
    await fn(page)
    page.close()
  } finally {
    await stopAndRemove([browser], dir)
  }
}

// The Foundation type roles as the preview's boundary states them (rem, so zoom applies).
const FOUNDATION_TOKENS = "--type-meta-size:.75rem;--type-label-size:.75rem;--type-chrome-size:.8125rem;--type-body-size:.875rem;--type-title-size:1.0625rem;--type-heading-size:1.5rem;--type-reading-size:1rem"
const SHIPPED_TOKENS = "--type-meta-size:.625rem;--type-label-size:.6875rem;--type-chrome-size:.75rem;--type-body-size:.8125rem;--type-title-size:.9375rem;--type-heading-size:1.25rem;--type-reading-size:.9375rem"
const measureHtml = async (page, html, rootFontSize = "") => {
  const { measure } = await import("./rendered-browser.mjs")
  await page.evaluate(`document.documentElement.style.fontSize=${JSON.stringify(rootFontSize)};document.body.innerHTML=${JSON.stringify(`<main id="m">${html}</main>`)};1`)
  return page.evaluate(`(${measure.toString()})('#m')`)
}
const role = (name) => `font-size:var(--type-${name}-size)`
const boundary = (inner, tokens = FOUNDATION_TOKENS) => `<div data-palette="p" data-foundation="mint" style="${tokens}">${inner}</div>`

test("a Foundation preview's role sizes are accepted, and are not counted as shipped sizes", async (t) => {
  await withBlankPage(t, async (page) => {
    const { foundationFailures, compare, roleFaces } = await import("./rendered-contract.mjs")
    const r = await measureHtml(
      page,
      boundary(["meta", "label", "chrome", "body", "title", "heading", "reading"].map((n) => `<span style="${role(n)}">${n}</span>`).join("")),
    )
    assert.deepEqual(foundationFailures(r.foundation, "t"), [])
    assert.deepEqual(r.sizes, [], "nothing leaked into the shipped sizes")
    assert.deepEqual(compare({ k: { sizes: r.sizes, faces: [...roleFaces], issues: {} } }, {}, "t"), [])
    assert.ok(r.foundation.sizes.includes("24px") && r.foundation.sizes.includes("17px"))
  })
})

test("an unintended size inside a Foundation preview is rejected, including a fixed size and a fractional one", async (t) => {
  await withBlankPage(t, async (page) => {
    const { foundationFailures } = await import("./rendered-contract.mjs")
    const r = await measureHtml(page, boundary('<span style="font-size:37px">a</span><span style="font-size:12.04px">b</span><span style="font-size:15px">c</span>'))
    assert.deepEqual(r.foundation.unexpected, ["12.04px", "15px", "37px"])
    assert.equal(foundationFailures(r.foundation, "t").length, 3)
  })
})

test("inside a Foundation preview a Cite chip is accepted at the label role and rejected at its inline 0.86em size", async (t) => {
  await withBlankPage(t, async (page) => {
    const chip = (size) => `<button data-slot="cite-chip" style="font-size:${size}"><span>ref</span></button>`
    const label = await measureHtml(page, boundary(`<div style="${role("body")}">${chip("var(--type-label-size)")}</div>`))
    assert.deepEqual(label.foundation.unexpected, [])
    const inline = await measureHtml(page, boundary(`<div style="${role("body")}">${chip("0.86em")}</div>`))
    assert.deepEqual(inline.foundation.unexpected, ["12.04px"])
  })
})

test("Foundation sizes follow the root size: scaled role text passes, text that does not scale is rejected", async (t) => {
  await withBlankPage(t, async (page) => {
    const scaled = await measureHtml(page, boundary(`<span style="${role("heading")}">h</span><span style="${role("body")}">b</span>`), "24px")
    assert.deepEqual(scaled.foundation.unexpected, [])
    assert.deepEqual(scaled.foundation.sizes, ["21px", "36px"])
    const fixed = await measureHtml(page, boundary('<span style="font-size:16px">r</span>'), "24px")
    assert.deepEqual(fixed.foundation.unexpected, ["16px"], "16px is the reading role at 100% but not at 150%")
  })
})

test("a shipped palette nested in a Foundation preview is held to the shipped sizes, and leaks are caught", async (t) => {
  await withBlankPage(t, async (page) => {
    const { compare, roleFaces } = await import("./rendered-contract.mjs")
    const nested = (inner) => boundary(`<span style="${role("body")}">outer</span><div data-palette="q" style="${SHIPPED_TOKENS}">${inner}</div>`)
    const clean = await measureHtml(page, nested(`<span style="${role("body")}">inner</span>`))
    assert.deepEqual(clean.sizes, ["13px"], "the nested palette's own body role, checked as shipped")
    assert.deepEqual(clean.foundation.sizes, ["14px"])
    assert.deepEqual(compare({ k: { sizes: clean.sizes, faces: [...roleFaces], issues: {} } }, {}, "t"), [])
    // The preview's heading size appearing inside the nested shipped palette is a leak and fails the shipped contract.
    const leaked = await measureHtml(page, nested('<span style="font-size:24px">inner</span>'))
    assert.deepEqual(leaked.foundation.unexpected, [])
    assert.equal(compare({ k: { sizes: leaked.sizes, faces: [...roleFaces], issues: {} } }, {}, "t").length, 1)
  })
})

test("outside any Foundation boundary the shipped contract applies unchanged", async (t) => {
  await withBlankPage(t, async (page) => {
    const { compare, roleFaces, foundationFailures } = await import("./rendered-contract.mjs")
    const r = await measureHtml(page, `<div data-palette="p" style="${SHIPPED_TOKENS}"><span style="font-size:24px">x</span><span style="font-size:13px">y</span></div><span style="font-size:14px">z</span>`)
    assert.deepEqual(r.sizes, ["13px", "14px", "24px"])
    assert.equal(r.foundation.texts, 0)
    assert.deepEqual(foundationFailures(r.foundation, "t"), [])
    assert.equal(compare({ k: { sizes: r.sizes, faces: [...roleFaces], issues: {} } }, {}, "t").length, 2)
  })
})
