#!/usr/bin/env node
/** A dialog with a DialogBody, opened by keyboard in the gallery, at 1280 and 390, over the desk and inside
 * a window, in dark and light. A long review used to open scrolled past its title, with Back and Apply below
 * the fold and a focus ring on the title. Also checks that a dialog without a body still scrolls as a whole.
 * Starts its own gallery server. Every assertion is recorded; any failure fails the process.
 *   node scripts/dialog-body.mjs [--out <dir>]
 * Writes report.json and one capture per state to --out.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { inflateSync } from "node:zlib"
import { freePort, openPage, sleep, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-dialog-body-check") : process.argv[arg + 1])
const chrome =
  process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
if (!chrome) throw new Error("No Chrome; set CHROME")
const temp = mkdtempSync(join(tmpdir(), "surface-dialog-body-"))
mkdirSync(out, { recursive: true })

const viewports = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const scopes = ["desk", "window"]
// Light is the light document theme and the gallery's light palette (the window-scope dialog draws
// inside the gallery's palette, the desk one in the document's theme): both must be light.
const themes = [
  { name: "dark", query: "theme=dark&palette=blade-runner" },
  { name: "light", query: "theme=light&palette=audit-light" },
]
const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  if (!ok) failures.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`)
  return !!ok
}

/** One pixel of a PNG capture clipped to 1x1: [r, g, b]. */
function pixel(png) {
  let offset = 8
  let colorType = 0
  const data = []
  while (offset < png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString("ascii", offset + 4, offset + 8)
    const body = png.subarray(offset + 8, offset + 8 + length)
    if (type === "IHDR") colorType = body[9]
    if (type === "IDAT") data.push(body)
    offset += 12 + length
  }
  const raw = inflateSync(Buffer.concat(data))
  if (![2, 6].includes(colorType)) throw new Error(`Unexpected PNG colour type ${colorType}`)
  // One pixel in one row: every PNG filter reduces to the raw bytes (no left or upper neighbour).
  return [raw[1], raw[2], raw[3]]
}
/** A computed box-shadow that draws nothing: none, or only transparent zero-size shadows. */
const noShadow = (value) =>
  value === "none" ||
  value
    .split(/,(?![^(]*\))/)
    .every((shadow) => /rgba\(0, 0, 0, 0\)|transparent/.test(shadow) || /^(?:\S+\s+)?(?:0px\s+){3}0px$/.test(shadow.trim()))
const luminance = ([r, g, b]) => {
  const c = (v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b)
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
    { stdio: "ignore" },
  )
  page = await openPage(cdp)
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s, what = s, tries = 100) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(50)
    }
    throw new Error(`Browser condition timed out: ${what}`)
  }
  const KEYS = {
    Tab: { code: "Tab", windowsVirtualKeyCode: 9 },
    Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
    Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
    PageDown: { code: "PageDown", windowsVirtualKeyCode: 34 },
  }
  const press = async (key, shift = false) => {
    const modifiers = shift ? 8 : 0
    if (shift)
      await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, modifiers })
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key, modifiers, ...KEYS[key] })
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers, ...KEYS[key], text: undefined })
    if (shift) await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16 })
    await sleep(150)
  }
  const shot = async (name) => {
    const r = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64"))
  }
  const sample = async (x, y) => {
    const r = await page.send("Page.captureScreenshot", { format: "png", clip: { x, y, width: 1, height: 1, scale: 1 } })
    return pixel(Buffer.from(r.data, "base64"))
  }
  const load = async (viewport, theme) => {
    await page.send("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: false })
    await page.send("Page.navigate", { url: `${base}/gallery.html?${theme.query}#overlays` })
    await until(`!!document.querySelector('[data-gallery-section="overlays"] [data-testid="review-desk-trigger"]')`, "overlays fixture renders")
    // The app puts its palette on the document root; the standalone gallery puts it on its own wrapper,
    // which a desk-scope overlay (portalled to <body>) is outside of. Mirror the app: the root carries it.
    const rooted = await ev(`(()=>{const w=document.querySelector('[data-gallery-section]')?.closest('[data-palette]'); if(!w) return null
      const r=document.documentElement
      for(const n of [...w.style]) if(n.startsWith('--')) r.style.setProperty(n,w.style.getPropertyValue(n))
      r.dataset.palette=w.dataset.palette; r.classList.toggle('dark',w.classList.contains('dark')); r.style.colorScheme=w.style.colorScheme
      return w.dataset.palette})()`)
    if (!rooted) throw new Error("Gallery palette wrapper not found")
    await ev("document.fonts.ready.then(()=>true)")
    await sleep(200)
  }
  /** Focus a trigger (the page scrolls it into view) and open it with Enter. */
  const openByKeyboard = async (find, view = find) => {
    // The trigger, or the window that owns the dialog, is brought into view first, as a person would.
    const focused = await ev(`(()=>{const t=${find}; if(!t) return false; (${view}).scrollIntoView({block:"center"}); t.focus({preventScroll:true}); return document.activeElement===t})()`)
    if (!focused) throw new Error(`Trigger not focusable: ${find}`)
    await press("Enter")
  }
  const bySelector = (selector) => `document.querySelector(${JSON.stringify(selector)})`
  // Everything one state needs, measured in the page.
  const state = (popupSelector) => `(()=>{
    const popup=document.querySelector(${JSON.stringify(popupSelector)})
    if(!popup) return null
    const body=popup.querySelector(':scope > [data-slot="dialog-body"]')
    const title=popup.querySelector('[data-slot="dialog-title"]')
    const close=popup.querySelector(':scope > [data-slot="dialog-close"]')
    const footer=popup.querySelector(':scope > [data-slot="dialog-footer"]')
    const buttons=footer?[...footer.querySelectorAll('button')]:[]
    const rect=(el)=>{if(!el) return null; const r=el.getBoundingClientRect(); return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}}
    const pr=rect(popup)
    const vw=innerWidth, vh=innerHeight
    const inside=(r,box)=>!!r&&r.left>=box.left-0.5&&r.top>=box.top-0.5&&r.right<=box.right+0.5&&r.bottom<=box.bottom+0.5
    const hit=(el)=>{if(!el) return false; const r=el.getBoundingClientRect(); const at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2); return !!at&&(at===el||el.contains(at))}
    const text=title?(()=>{const range=document.createRange(); range.selectNodeContents(title); return [...range.getClientRects()].reduce((m,r)=>Math.max(m,r.right),0)})():0
    const a=document.activeElement
    const ts=title&&getComputedStyle(title), bs=body&&getComputedStyle(body), ps=getComputedStyle(popup)
    const named=buttons.map(b=>({text:b.textContent.trim(),rect:rect(b),inViewport:inside(rect(b),{left:0,top:0,right:vw,bottom:vh}),inPopup:inside(rect(b),pr),hit:hit(b)}))
    return {
      popup:{rect:pr,scrollTop:popup.scrollTop,scrollHeight:popup.scrollHeight,clientHeight:popup.clientHeight,overflowY:ps.overflowY,background:ps.backgroundColor},
      body:body&&{scrollTop:body.scrollTop,scrollHeight:body.scrollHeight,clientHeight:body.clientHeight,tabIndex:body.tabIndex,hasTabindex:body.hasAttribute('tabindex'),role:body.getAttribute('role'),labelledBy:body.getAttribute('aria-labelledby'),boxShadow:bs.boxShadow,focusVisible:body.matches(':focus-visible'),overscroll:bs.overscrollBehaviorY},
      title:title&&{id:title.id,tabIndex:title.tabIndex,rect:rect(title),textRight:text,outlineStyle:ts.outlineStyle,outlineWidth:ts.outlineWidth,boxShadow:ts.boxShadow,inViewport:inside(rect(title),{left:0,top:0,right:vw,bottom:vh}),inPopup:inside(rect(title),pr),hit:hit(title)},
      close:rect(close),
      buttons:named,
      active:{isTitle:a===title,isBody:a===body,inBody:!!body&&body.contains(a)&&a!==body,inPopup:popup.contains(a),label:a?.getAttribute?.('aria-label')||a?.textContent?.trim().slice(0,40)||a?.tagName},
    }
  })()`
  const pageState = async (sel) => {
    const s = await ev(state(sel))
    if (s) s.active.isFirstBodyControl = await ev(`(()=>{const p=document.querySelector(${JSON.stringify(sel)}); const b=p?.querySelector(':scope > [data-slot="dialog-body"]'); const f=b?.querySelector('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[role="checkbox"]'); return !!f&&f===document.activeElement})()`)
    return s
  }

  const report = { runs: {}, themes: {}, existing: {} }
  for (const theme of themes)
    for (const viewport of viewports)
      for (const scope of scopes) {
        const key = `${theme.name}/${viewport.width}/${scope}`
        const id = `review-${scope}`
        const sel = `[data-testid="${id}"]`
        const run = (report.runs[key] = {})
        const c = (name, ok, detail) => check(`${key}: ${name}`, ok, detail)
        await load(viewport, theme)
        await openByKeyboard(
          bySelector(`[data-testid="${id}-trigger"]`),
          bySelector(scope === "window" ? '[data-testid="review-window-owner"]' : `[data-testid="${id}-trigger"]`),
        )
        try {
          await until(`!!document.querySelector('${sel}[data-open]')`, `${key}: dialog opens`)
          await until(`document.querySelector('${sel}')?.contains(document.activeElement)`, `${key}: focus moves into the dialog`)
        } catch (error) {
          c("opens by keyboard with focus inside", false, error.message)
          await shot(`${theme.name}-${viewport.width}-${scope}-failed-open`)
          continue
        }
        await sleep(350)
        const open = (run.open = await pageState(sel))
        await shot(`${theme.name}-${viewport.width}-${scope}-open`)
        c("popup scrollTop 0 on open", open.popup.scrollTop === 0, open.popup.scrollTop)
        c("body present", !!open.body)
        if (!open.body) continue
        c("body scrollTop 0 on open", open.body.scrollTop === 0, open.body.scrollTop)
        c("title inside viewport and popup, unobscured", open.title.inViewport && open.title.inPopup && open.title.hit, open.title.rect)
        for (const label of ["Back", "Apply"]) {
          const b = open.buttons.find((x) => x.text === label)
          c(`${label} inside viewport and popup, unobscured`, b?.inViewport && b?.inPopup && b?.hit, b)
        }
        c("focus starts on the title", open.active.isTitle, open.active.label)
        c("title draws no outline", open.title.outlineStyle === "none", open.title.outlineStyle)
        c("title draws no ring", noShadow(open.title.boxShadow), open.title.boxShadow)
        c("title is not a Tab stop (tabIndex -1)", open.title.tabIndex === -1, open.title.tabIndex)
        c("popup has no scrollable overflow", open.popup.scrollHeight <= open.popup.clientHeight + 1 && !["auto", "scroll"].includes(open.popup.overflowY), open.popup)
        c("body overflows its box", open.body.scrollHeight > open.body.clientHeight + 1, open.body)
        c("body scroller is a Tab stop (tabIndex 0)", open.body.tabIndex === 0 && open.body.hasTabindex, open.body.tabIndex)
        c("body scroller is a region named by the title", open.body.role === "region" && open.body.labelledBy === open.title.id && !!open.title.id, { role: open.body.role, labelledBy: open.body.labelledBy, title: open.title.id })
        c("body contains its scroll (overscroll contain)", open.body.overscroll === "contain", open.body.overscroll)
        c("long title's right edge clears the close button", !!open.close && open.title.rect.right <= open.close.left && open.title.textRight <= open.close.left, { title: open.title.rect.right, text: open.title.textRight, close: open.close?.left })

        await press("Tab")
        const tabbed = (run.tab = await pageState(sel))
        c("Tab from the title reaches the body scroller or its first control", tabbed.active.isBody || tabbed.active.isFirstBodyControl, tabbed.active.label)
        if (tabbed.active.isBody) {
          c("keyboard-focused body scroller draws a visible ring", tabbed.body.focusVisible && tabbed.body.boxShadow !== "none", tabbed.body.boxShadow)
          await shot(`${theme.name}-${viewport.width}-${scope}-body-focused`)
          await press("PageDown")
          const scrolled = (run.pageDown = await pageState(sel))
          c("PageDown on the focused scroller scrolls the body", scrolled.body.scrollTop > 0, scrolled.body.scrollTop)
          c("popup still not scrolled", scrolled.popup.scrollTop === 0, scrolled.popup.scrollTop)
          c("title still in view while the body is scrolled", scrolled.title.inViewport && scrolled.title.inPopup && scrolled.title.hit, scrolled.title.rect)
          for (const label of ["Back", "Apply"]) {
            const b = scrolled.buttons.find((x) => x.text === label)
            c(`${label} still in view while the body is scrolled`, b?.inViewport && b?.inPopup && b?.hit, b)
          }
          await shot(`${theme.name}-${viewport.width}-${scope}-scrolled`)
          await press("Tab")
          const control = await pageState(sel)
          c("Tab from the scroller reaches the first body control", control.active.isFirstBodyControl, control.active.label)
          await press("Tab", true)
          const back = await pageState(sel)
          c("Shift+Tab from the first body control returns to the scroller, not the title", back.active.isBody && !back.active.isTitle, back.active.label)
        }
        await press("Tab", true)
        const wrapped = (run.shiftTab = await pageState(sel))
        c("Shift+Tab from the start of the body never lands on the title", !wrapped.active.isTitle && wrapped.active.inPopup, wrapped.active.label)

        {
          const r = open.popup.rect
          const px = await sample(r.left + 3, r.top + r.height / 2)
          const lum = luminance(px)
          const computed = await ev(`(()=>{const c=document.createElement('canvas'); c.width=c.height=1; const x=c.getContext('2d'); x.fillStyle=${JSON.stringify(open.popup.background)}; x.fillRect(0,0,1,1); return [...x.getImageData(0,0,1,1).data].slice(0,3)})()`)
          report.themes[key] = { pixel: px, pixelLuminance: lum, computedBackground: open.popup.background, computedRgb: computed, computedLuminance: luminance(computed) }
          if (theme.name === "light")
            c("light theme renders light (pixel and computed background)", lum > 0.6 && luminance(computed) > 0.6, report.themes[key])
          else c("dark theme renders dark (pixel and computed background)", lum < 0.1 && luminance(computed) < 0.1, report.themes[key])
        }

        // The control that runs to the body's edge: its focus ring stays inside the scrollport, unclipped.
        const edge = await ev(`(()=>{const p=document.querySelector('${sel}'); const b=p.querySelector(':scope > [data-slot="dialog-body"]'); const t=b.querySelector('textarea'); t.focus()
          const r=t.getBoundingClientRect(), br=b.getBoundingClientRect(); const ring=parseFloat(getComputedStyle(t).getPropertyValue('--tw-ring-shadow').match(/(\\d+(?:\\.\\d+)?)px\\)?$/)?.[1]||'3')
          return {ring, left:r.left-br.left, right:(br.left+b.clientLeft+b.clientWidth)-r.right, focusVisible:t.matches(':focus-visible'), boxShadow:getComputedStyle(t).boxShadow}})()`)
        c("edge control's focus ring fits inside the body's scrollport", edge.focusVisible && edge.left >= 3 && edge.right >= 3, edge)
        await shot(`${theme.name}-${viewport.width}-${scope}-edge-control-focused`)
        await press("Escape")
        try {
          await until(`!document.querySelector('${sel}')`, `${key}: Escape closes`, 40)
          c("Escape closes", true)
        } catch {
          c("Escape closes", false)
        }
        await sleep(200)
        const returned = await ev(`document.activeElement===document.querySelector('[data-testid="${id}-trigger"]')`)
        c("focus returns to the opener", returned, await ev("document.activeElement?.textContent?.trim().slice(0,40)"))
      }

  // A dialog without DialogBody keeps its old behaviour: the popup is the scroll container.
  for (const viewport of [
    { width: 390, height: 180 },
    { width: 1280, height: 120 },
  ]) {
    const key = `existing/${viewport.width}x${viewport.height}`
    const c = (name, ok, detail) => check(`${key}: ${name}`, ok, detail)
    await load(viewport, themes[0])
    await openByKeyboard(
      `[...document.querySelectorAll('[data-gallery-section="overlays"] button')].find(b=>b.textContent.trim()==="Open dialog")`,
    )
    const sel = '[data-slot="dialog-content"]'
    try {
      await until(`!!document.querySelector('${sel}[data-open]')`, `${key}: dialog opens`)
    } catch (error) {
      c("existing dialog opens", false, error.message)
      continue
    }
    await sleep(350)
    const s = (report.existing[key] = await pageState(sel))
    c("existing dialog has no body", !s.body)
    c("popup is the scroll container (overflow auto)", s.popup.overflowY === "auto", s.popup.overflowY)
    c("popup content overflows and the popup scrolls", s.popup.scrollHeight > s.popup.clientHeight + 1, s.popup)
    const moved = await ev(`(()=>{const p=document.querySelector('${sel}'); p.scrollTop=20; return p.scrollTop})()`)
    c("popup scrollTop can move", moved > 0, moved)
    c("focus starts on the first control, as before", !s.active.isTitle && s.active.inPopup, s.active.label)
    await shot(`existing-${viewport.width}x${viewport.height}`)
    await press("Escape")
    try {
      await until(`!document.querySelector('${sel}')`, `${key}: Escape closes`, 40)
      c("Escape closes", true)
    } catch {
      c("Escape closes", false)
    }
  }
  writeFileSync(join(out, "report.json"), `${JSON.stringify({ passed: failures.length === 0, failures, checks, ...report }, null, 2)}\n`)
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
  browser?.kill()
  vite?.kill()
  await sleep(250)
  rmSync(temp, { recursive: true, force: true })
}
if (failures.length) {
  console.error(`dialog body: ${failures.length} failed of ${checks.length}\n${failures.join("\n")}`)
  process.exitCode = 1
} else console.log(`dialog body: ${checks.length} checks pass; report ${join(out, "report.json")}`)
