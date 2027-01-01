#!/usr/bin/env node
/** The radial wheel against the real Send to… confirmation and slow work, in the gallery
 * (specimen display/radial-actions-run), for three review findings on the radial presentation:
 *  1. a receipt only for a confirmed, successful run: Send cancelled / refused / sent gives 0 / 0 / 1 receipts;
 *  2. a submenu's targets are frozen when it opens: remove or reorder one while open and its place stays,
 *     by keyboard and by pointer, and nothing else fires in its place;
 *  4. two providers sharing id "inbox", both registered throughout: with A eligible when Send opens, then B
 *     enabled and A disabled, place 1 keeps a disabled A and nothing opens for B (keyboard and pointer);
 *     B is reachable only after the submenu is reopened;
 *  3. a run belongs to the wheel that started it: click away while it works (not a cancel), open the wheel
 *     again, and a late finish or failure neither closes nor refocuses the new one, and is reported once.
 * Starts its own gallery server. Every assertion is recorded; any failure fails the process.
 *   node scripts/radial-actions.mjs [--out <dir>]
 * Writes report.json and a capture per state to --out.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-radial-actions-check") : process.argv[arg + 1])
const chrome =
  process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
if (!chrome) throw new Error("No Chrome; set CHROME")
const temp = mkdtempSync(join(tmpdir(), "surface-radial-actions-"))
mkdirSync(out, { recursive: true })

const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  if (!ok) failures.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`)
  return !!ok
}

let vite, browser, page
let serverLog = ""
try {
  const port = await freePort(),
    cdp = await freePort()
  vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--config", "web/vite.gallery.config.ts"], {
    cwd: root,
    env: { ...process.env, GALLERY_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  })
  for (const stream of [vite.stdout, vite.stderr]) stream.on("data", (b) => (serverLog = (serverLog + b).slice(-8000)))
  const base = `http://127.0.0.1:${port}`
  try {
    await waitFor(`${base}/gallery.html`)
  } catch (error) {
    throw new Error(`${error.message}\n${serverLog}`)
  }
  browser = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      ...(process.getuid?.() === 0 || process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
      `--remote-debugging-port=${cdp}`,
      `--user-data-dir=${join(temp, "chrome")}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  )
  const errors = []
  page = await openPage(cdp, {
    onEvent: (method, params) => {
      if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails?.exception?.description ?? "exception")
      if (method === "Runtime.consoleAPICalled" && params.type === "error")
        errors.push(params.args?.map((a) => a.value ?? a.description).join(" "))
    },
  })
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s, what = s, tries = 80) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(50)
    }
    throw new Error(`Browser condition timed out: ${what}`)
  }
  /** True when `s` does not come true within `ms` (for "nothing happens"). */
  const never = async (s, ms = 700) => {
    for (let t = 0; t < ms; t += 50) {
      if (await ev(s)) return false
      await sleep(50)
    }
    return true
  }
  const KEYS = {
    Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
    Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
    Tab: { code: "Tab", windowsVirtualKeyCode: 9 },
    1: { code: "Digit1", windowsVirtualKeyCode: 49, text: "1" },
    2: { code: "Digit2", windowsVirtualKeyCode: 50, text: "2" },
    3: { code: "Digit3", windowsVirtualKeyCode: 51, text: "3" },
  }
  const press = async (key) => {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key, ...KEYS[key] })
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key, ...KEYS[key], text: undefined })
    await sleep(120)
  }
  const mouse = async (x, y) => {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })
    await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 })
    await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 })
    await sleep(150)
  }
  const centre = async (selector) => {
    const r = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return null; const b=e.getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
    if (!r) throw new Error(`Not found: ${selector}`)
    return r
  }
  const click = async (selector) => {
    const { x, y } = await centre(selector)
    await mouse(x, y)
  }
  const shot = async (name) => {
    const r = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64"))
  }

  const TRIGGER = `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="Run actions")`
  const WHEEL = '[data-slot="radial-actions"]'
  const wheelOpen = `!!document.querySelector('${WHEEL}')`
  const dialogFor = (label) =>
    `[...document.querySelectorAll('[data-slot="dialog-title"]')].some(t=>t.textContent.trim()==="Send to ${label}?")`
  const dialogOpen = `!!document.querySelector('[data-slot="dialog-content"][data-open]')`
  const status = () => ev(`document.querySelector('[data-testid="radial-run-status"]').textContent`)
  const counts = async () => {
    const m = /Receipts: (\d+)\. Cancelled: (\d+)\. Sent: (.*)\. Slow work: (\w+)\./.exec(await status())
    return { receipts: Number(m[1]), cancels: Number(m[2]), sent: m[3], slow: m[4] }
  }
  const menuLabel = () => ev(`document.querySelector('${WHEEL} [role="menu"]')?.getAttribute('aria-label')`)
  const slot = (n) =>
    ev(`(()=>{const b=document.querySelector('${WHEEL} [data-radial-slot="${n}"]'); return b?{label:b.textContent.replace(/\\d$/,'').trim(),disabled:b.getAttribute('aria-disabled')==='true',reason:b.getAttribute('aria-description')}:null})()`)
  const wheelStatus = () => ev(`document.querySelector('${WHEEL} [data-slot="radial-menu-status"]')?.textContent`)
  const focusInWheel = () => ev(`!!document.querySelector('${WHEEL}')?.contains(document.activeElement)`)
  const onTrigger = () => ev(`document.activeElement===(${TRIGGER})`)
  const toast = () => ev(`document.querySelector('[data-slot="object-action-toast"]')?.textContent ?? ""`)

  const load = async () => {
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await page.navigate(`${base}/gallery.html?specimen=${encodeURIComponent("display/radial-actions-run")}&palette=blade-runner&theme=dark`)
    await until(`!!(${TRIGGER})`, "the specimen draws")
    await ev("document.fonts.ready.then(()=>true)")
    await sleep(200)
  }
  /** Open the wheel from the keyboard, as a person would. */
  const openByKeyboard = async () => {
    await ev(`(${TRIGGER}).focus()`)
    await press("Enter")
    await until(wheelOpen, "the wheel opens")
    await sleep(100)
  }
  let c
  /** One finding's scenarios: a failure inside is recorded, and the next finding still runs. */
  const section = async (name, fn) => {
    try {
      await fn()
    } catch (error) {
      check(`${name}: scenario completed`, false, String(error?.message ?? error))
    }
  }
  /** Escape steps back out of a submenu before it closes: press until it is closed. */
  const closeWheel = async () => {
    for (let i = 0; i < 3 && (await ev(wheelOpen)); i++) {
      await press("Escape")
      await sleep(150)
    }
  }
  const reset = async () => {
    await load()
    if (!(await never(wheelOpen, 100))) throw new Error("the wheel should start closed")
  }

  await section("outside focus", async () => {
    await reset()
    await openByKeyboard()
    await mouse(5, 5)
    check("pressing blank space returns focus to the trigger", !(await ev(wheelOpen)) && (await onTrigger()))

    await openByKeyboard()
    const other = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === "Fail slow work")`
    const point = await ev(`(() => { const r = (${other}).getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2] })()`)
    await mouse(...point)
    check("pressing another control leaves focus there", !(await ev(wheelOpen)) && await ev(`document.activeElement === (${other})`))
  })

  await section("finding 1", async () => {
  await reset()
  const start = await counts()
  check("starts with no receipt, no cancel, nothing sent", start.receipts === 0 && start.cancels === 0 && start.sent === "nothing", start)

  // Cancel (by pointer, in the real confirmation).
  await openByKeyboard()
  await press("1") // Send to…
  await press("1") // Target A
  await until(dialogFor("Target A"), "the real confirmation opens for Target A")
  await shot("1-send-asking")
  c = await counts()
  check("1 cancel: no receipt and nothing sent while the owner is still being asked", c.receipts === 0 && c.sent === "nothing", c)
  check("1 cancel: the wheel waits behind the confirmation", await ev(wheelOpen))
  await click('[data-slot="dialog-footer"] button:first-child')
  await until(`!(${dialogOpen})`, "the confirmation closes")
  await sleep(300)
  c = await counts()
  const afterCancel = c
  check("1 cancel: no receipt, nothing sent, cancel reported once", c.receipts === 0 && c.sent === "nothing" && c.cancels === 1, c)
  check("1 cancel: the wheel is closed", !(await ev(wheelOpen)))

  // Failure (by keyboard: the confirmation takes the keys while the wheel waits).
  await openByKeyboard()
  await press("1")
  await press("3") // Target Refuses
  await until(dialogFor("Target Refuses"), "the confirmation opens for Target Refuses")
  await until('document.activeElement?.textContent?.trim()==="Cancel"', "focus on Cancel")
  await press("Tab") // Cancel -> Send
  await until('document.activeElement?.textContent?.trim()==="Send"', "focus on Send")
  await press("Enter")
  await until(`!(${dialogOpen})`, "the confirmation closes after Send, by keyboard")
  await sleep(400)
  c = await counts()
  check("1 failure: no receipt, nothing sent, no cancel", c.receipts === 0 && c.sent === "nothing" && c.cancels === afterCancel.cancels, c)
  check("1 failure: the wheel says why and stays for another choice", (await ev(wheelOpen)) && /refused it/.test((await wheelStatus()) ?? ""), await wheelStatus())
  await shot("1-send-refused")
  await closeWheel()

  // Success.
  await openByKeyboard()
  await press("1")
  await press("2") // Target B
  await until(dialogFor("Target B"), "the confirmation opens for Target B")
  await until('document.activeElement?.textContent?.trim()==="Cancel"', "focus on Cancel")
  await press("Tab")
  await until('document.activeElement?.textContent?.trim()==="Send"', "focus on Send")
  await press("Enter")
  await until(`/Target B/.test(document.querySelector('[data-testid="radial-run-status"]').textContent.split('Sent:')[1]??'')`, "Target B is sent to")
  await sleep(500)
  c = await counts()
  check("1 success: one receipt, sent once", c.receipts === 1 && c.sent === "Target B", c)
  check("1 success: the wheel closed and the trigger has the focus", !(await ev(wheelOpen)) && (await onTrigger()), await ev("document.activeElement?.textContent"))
  const done = await counts()
  check("1 cancel / failure / success gave 0 / 0 / 1 receipts", afterCancel.receipts === 0 && done.receipts === 1)

  })

  await section("finding 2", async () => {
  // Keyboard: remove A while Send to… is open, press 1.
  await reset()
  await openByKeyboard()
  await press("1")
  check("2 keyboard: Send to… is open with A in place 1", (await slot(0))?.label === "Target A" && (await slot(1))?.label === "Target B", [await slot(0), await slot(1)])
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="Remove target A").click()`)
  await sleep(150)
  const gone = await slot(0)
  check("2 keyboard: A keeps place 1, disabled, with a reason", gone?.label === "Target A" && gone.disabled && /no longer available/.test(gone.reason ?? ""), gone)
  check("2 keyboard: B has not moved up", (await slot(1))?.label === "Target B" && !(await slot(1)).disabled, await slot(1))
  await shot("2-target-removed")
  await press("1")
  check("2 keyboard: pressing 1 sends nothing and asks nothing", await never(dialogOpen), await status())
  check("2 keyboard: the wheel says A is no longer available", /Target A.*no longer available/.test((await wheelStatus()) ?? ""), await wheelStatus())
  await press("2")
  check("2 keyboard: pressing 2 asks about B", await until(dialogFor("Target B"), "B asked").catch(() => false))
  await press("Escape")
  await sleep(300)
  c = await counts()
  check("2 keyboard: nothing was sent", c.sent === "nothing", c)

  // Keyboard: reorder while open.
  await reset()
  await openByKeyboard()
  await press("1")
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="Reverse targets").click()`)
  await sleep(150)
  check("2 reorder: place 1 is still A", (await slot(0))?.label === "Target A", [await slot(0), await slot(1)])
  await press("1")
  check("2 reorder: pressing 1 asks about A, not the target now first", await until(dialogFor("Target A"), "A asked").catch(() => false))
  await press("Escape")
  await sleep(300)

  // Pointer: remove A, then click its place.
  await reset()
  await reset()
  {
    const { x, y } = await ev(`(()=>{const b=(${TRIGGER}).getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
    await mouse(x, y) // press and release on the trigger: the wheel stays open to choose from
  }
  await until(wheelOpen, "the wheel opens by pointer")
  await click(`${WHEEL} [data-radial-slot="0"]`) // Send to…
  await until(`document.querySelector('${WHEEL} [role="menu"]')?.getAttribute('aria-label')?.startsWith('Send to')`, "Send to… opens by pointer")
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="Remove target A").click()`)
  await sleep(150)
  const pointerGone = await slot(0)
  check("2 pointer: A keeps place 1, disabled", pointerGone?.label === "Target A" && pointerGone.disabled, pointerGone)
  const aBox = await centre(`${WHEEL} [data-radial-slot="0"]`)
  await mouse(aBox.x, aBox.y)
  check("2 pointer: clicking A's place asks nothing and sends nothing", await never(dialogOpen), await status())
  await mouse((await centre(`${WHEEL} [data-radial-slot="1"]`)).x, (await centre(`${WHEEL} [data-radial-slot="1"]`)).y)
  check("2 pointer: clicking place 2 asks about B", await until(dialogFor("Target B"), "B asked").catch(() => false))
  await click('[data-slot="dialog-footer"] button:first-child')
  await sleep(400)
  check("2 pointer: nothing was sent", (await counts()).sent === "nothing", await counts())

  })

  await section("finding 4", async () => {
  // Both inbox providers stay registered; only eligibility changes: A, then A+B, then B.
  const btn = (name) => ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)}).click()`)
  for (const how of ["keyboard", "pointer"]) {
    await reset()
    await btn("Only inbox A")
    await sleep(150)
    if (how === "keyboard") {
      await openByKeyboard()
      await press("1") // Send to…
    } else {
      const t = await ev(`(()=>{const b=(${TRIGGER}).getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
      await mouse(t.x, t.y)
      await until(wheelOpen, "the wheel opens by pointer")
      await click(`${WHEEL} [data-radial-slot="0"]`)
      await until(`document.querySelector('${WHEEL} [role="menu"]')?.getAttribute('aria-label')?.startsWith('Send to')`, "Send to… opens by pointer")
    }
    check(`4 ${how}: Send to… opens with only A eligible, in place 1`, (await slot(0))?.label === "Inbox A" && !(await slot(0)).disabled, [await slot(0), await slot(1)])
    await btn("Enable inbox B")
    await sleep(100)
    await btn("Disable inbox A")
    await sleep(150)
    const a = await slot(0)
    check(`4 ${how}: place 1 keeps a disabled A`, a?.label === "Inbox A" && a.disabled && /no longer available/.test(a.reason ?? ""), a)
    check(`4 ${how}: B has not taken a place`, !(await slot(1))?.label, await slot(1))
    await shot(`4-${how}-a-disabled`)
    if (how === "keyboard") await press("1")
    else {
      const box = await centre(`${WHEEL} [data-radial-slot="0"]`)
      await mouse(box.x, box.y)
    }
    check(`4 ${how}: no confirmation opens for B`, await never(dialogOpen), await status())
    check(`4 ${how}: nothing was sent`, (await counts()).sent === "nothing", await counts())
    // Reopened, B is reachable.
    await press("Escape") // back out of Send to…
    await sleep(150)
    await press("1")
    await sleep(150)
    check(`4 ${how}: reopening the submenu shows B in place 1`, (await slot(0))?.label === "Inbox B" && !(await slot(0)).disabled, await slot(0))
    await press("1")
    check(`4 ${how}: choosing it asks about B`, await until(dialogFor("Inbox B"), "B asked").catch(() => false))
    await press("Escape")
    await sleep(300)
    check(`4 ${how}: nothing was sent in the end`, (await counts()).sent === "nothing", await counts())
  }
  })

  await section("finding 3", async () => {
  for (const how of ["resolve", "reject"]) {
    await reset()
    const before = await counts()
    await openByKeyboard()
    await press("2") // Slow work
    await until(`/Slow work: running/.test(document.querySelector('[data-testid="radial-run-status"]').textContent)`, "the slow work runs")
    await mouse(5, 5)
    await sleep(200)
    check(`3 ${how}: clicking away closes the wheel`, !(await ev(wheelOpen)))
    let k = await counts()
    check(`3 ${how}: clicking away while it still runs reports no cancel`, k.cancels === before.cancels && k.receipts === before.receipts, k)
    await openByKeyboard() // a new wheel
    await press("1") // into Send to…, so the new wheel has a state of its own
    const newMenu = await menuLabel()
    check(`3 ${how}: the new wheel is inside Send to…`, /^Send to/.test(newMenu ?? ""), newMenu)
    await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(how === "resolve" ? "Finish slow work" : "Fail slow work")}).click()`)
    await sleep(500)
    k = await counts()
    check(
      `3 ${how}: the run ends once (${how === "resolve" ? "one receipt" : "no receipt, no cancel"})`,
      how === "resolve" ? k.receipts === before.receipts + 1 && k.cancels === before.cancels : k.receipts === before.receipts && k.cancels === before.cancels,
      k,
    )
    check(`3 ${how}: the new wheel is still open, still inside Send to…`, (await ev(wheelOpen)) && /^Send to/.test((await menuLabel()) ?? ""), await menuLabel())
    check(`3 ${how}: focus stayed in the new wheel, not moved to the trigger`, (await focusInWheel()) && !(await onTrigger()), await ev("document.activeElement?.outerHTML.slice(0,80)"))
    if (how === "reject") check("3 reject: the failure is shown, once", /Slow work failed/.test(await toast()), await toast())
    await shot(`3-late-${how}`)
  }
  })

  check("no page errors", errors.length === 0, errors)
  writeFileSync(join(out, "report.json"), `${JSON.stringify({ passed: failures.length === 0, failures, checks }, null, 2)}\n`)
} catch (error) {
  failures.push(String(error?.stack ?? error))
  writeFileSync(join(out, "report.json"), `${JSON.stringify({ passed: false, failures, checks, serverLog }, null, 2)}\n`)
  try {
    if (page) {
      const r = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, "failure.png"), Buffer.from(r.data, "base64"))
    }
  } catch {}
} finally {
  page?.close()
  await stopAndRemove([browser, vite], temp)
}
if (failures.length) {
  console.error(`radial actions: ${failures.length} failed of ${checks.length}\n${failures.join("\n")}`)
  process.exitCode = 1
} else console.log(`radial actions: ${checks.length} checks pass; report ${join(out, "report.json")}`)
