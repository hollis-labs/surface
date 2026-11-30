#!/usr/bin/env node
/** DiffView in the gallery (Display, "Diff"), inline and inside a Dialog with a DialogBody, at 1280 and 390,
 * in dark and light. Checks that the view never makes a scroller of its own (the page or the DialogBody
 * scrolls), that nothing overflows sideways at 390, that every added and removed line is marked by more than
 * its colour (a +/− marker with alternative text, and its line number), that collapsed context names its
 * count, that wrapped lines keep the number columns aligned, and that copying code leaves out numbers and
 * markers. Each detector is run against a broken control first. Starts its own gallery server.
 *   node scripts/diff-view.mjs [--out <dir>]
 * Writes report.json and screenshots to --out. Any failed assertion fails the process.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-diff-view-check") : process.argv[arg + 1])
const chrome =
  process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
if (!chrome) throw new Error("No Chrome; set CHROME")
const temp = mkdtempSync(join(tmpdir(), "surface-diff-view-"))
mkdirSync(out, { recursive: true })

const viewports = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const themes = [
  { name: "dark", query: "theme=dark&palette=blade-runner" },
  { name: "light", query: "theme=light&palette=audit-light" },
]
// The gallery fixture (web/src/gallery/diff.tsx): each file's status, and the modified file's gaps.
const FIXTURE = {
  statuses: ["modified", "added", "removed", "moved", "modified", "modified", "added"],
  gaps: [3, 20, 4],
  summaries: { 5: "Binary file, not shown", 6: "Too large to show: 48,210 lines" },
}
const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  if (!ok) failures.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`)
  return !!ok
}

/**
 * Everything checked of one DiffView, measured in the page. Serialized into it, so it has no outside
 * dependencies. `bound` is the box nothing may cross (the viewport, or the dialog's body).
 */
function inspect(view, bound) {
  const all = [view, ...view.querySelectorAll("*")]
  const scrollers = all
    .filter((el) => {
      const s = getComputedStyle(el)
      return ["auto", "scroll"].includes(s.overflowX) || ["auto", "scroll"].includes(s.overflowY)
    })
    .map((el) => `${el.tagName.toLowerCase()}[data-slot=${el.dataset.slot ?? ""}]`)
  const clipped = all
    .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline")
    .map((el) => `${el.tagName.toLowerCase()}[data-slot=${el.dataset.slot ?? ""}] ${el.scrollWidth}>${el.clientWidth}`)
  const b = bound.getBoundingClientRect()
  const outside = all
    .filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1)
    })
    .map((el) => `${el.tagName.toLowerCase()}[data-slot=${el.dataset.slot ?? ""}]`)
  const unmarked = []
  for (const line of view.querySelectorAll('[data-slot="diff-line"]')) {
    const op = line.dataset.op
    const marker = line.querySelector(':scope > [data-slot="diff-line-marker"]')
    const content = marker ? getComputedStyle(marker, "::before").content : "none"
    const [oldNo, newNo] = [...line.querySelectorAll(':scope > [data-slot="diff-line-number"]')].map((n) =>
      n.textContent.trim(),
    )
    const want = { add: ['"+"', '"Added line"', newNo], remove: ['"−"', '"Removed line"', oldNo] }[op]
    if (want && !(content.includes(want[0]) && content.includes(want[1]) && /^\d+$/.test(want[2] ?? "")))
      unmarked.push({ op, content, oldNo, newNo, text: line.textContent.slice(0, 40) })
    if (op === "context" && !(content === "none" || content === "normal") ) unmarked.push({ op, content })
    for (const part of line.querySelectorAll(
      ':scope > [data-slot="diff-line-number"], :scope > [data-slot="diff-line-marker"]',
    ))
      if (getComputedStyle(part).userSelect !== "none") unmarked.push({ op, selectable: part.dataset.slot })
  }
  const files = [...view.querySelectorAll('[data-slot="diff-file"]')].map((file) => {
    const texts = [...file.querySelectorAll('[data-slot="diff-line-text"]')]
    const lefts = new Set(texts.map((t) => Math.round(t.getBoundingClientRect().left)))
    const numberEdges = new Set(
      [...file.querySelectorAll('[data-slot="diff-line-number"][data-side="new"]')].map((n) =>
        Math.round(n.getBoundingClientRect().right),
      ),
    )
    const lh = texts[0] ? Number.parseFloat(getComputedStyle(texts[0]).lineHeight) : 0
    const wrapped = texts.filter((t) => t.getBoundingClientRect().height > lh * 1.5)
    // A wrapped line's continuation starts right of its first line: the hanging indent.
    // Measured as the leftmost text on the first line box against the leftmost on the ones after it.
    const hanging = wrapped.map((t) => {
      const range = document.createRange()
      range.selectNodeContents(t)
      const rects = [...range.getClientRects()].filter((r) => r.width > 0)
      const top = Math.min(...rects.map((r) => r.top))
      const first = Math.min(...rects.filter((r) => r.top < top + 2).map((r) => r.left))
      const rest = Math.min(...rects.filter((r) => r.top >= top + 2).map((r) => r.left))
      return Math.round(rest - first)
    })
    return {
      status: file.dataset.status,
      header: file.querySelector('[data-slot="diff-file-header"]')?.textContent ?? "",
      gaps: [...file.querySelectorAll('[data-slot="diff-gap"]')].map((g) => ({
        lines: Number(g.dataset.lines),
        text: g.querySelector(":scope > :not([aria-hidden])")?.textContent.trim() ?? "",
      })),
      summary: file.querySelector('[data-slot="diff-file-summary"]')?.textContent ?? null,
      textColumns: lefts.size,
      numberColumns: numberEdges.size,
      wrapped: wrapped.length,
      hanging,
      lines: file.querySelectorAll('[data-slot="diff-line"]').length,
    }
  })
  return { scrollers, clipped, outside, unmarked, files, height: view.getBoundingClientRect().height }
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
  page = await openPage(cdp)
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  await page.send("Accessibility.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s, what = s, tries = 100) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(50)
    }
    throw new Error(`Browser condition timed out: ${what}`)
  }
  const measure = (viewSelector, boundExpression) =>
    ev(`(${inspect.toString()})(document.querySelector(${JSON.stringify(viewSelector)}), ${boundExpression})`)
  /** Screenshot an element whole: the viewport is made tall enough for it, then put back. */
  const shotOf = async (name, selector, viewport) => {
    const height = await ev(`Math.ceil(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().height)`)
    await page.send("Emulation.setDeviceMetricsOverride", {
      ...viewport,
      height: Math.min(Math.max(viewport.height, height + 160), 6000),
      deviceScaleFactor: 1,
      mobile: false,
    })
    await sleep(250)
    await ev(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"start"});true`)
    await sleep(150)
    const r = await ev(
      `(()=>{const b=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:Math.max(0,b.left-12),y:Math.max(0,b.top-12),width:Math.min(innerWidth,b.width+24),height:b.height+24}})()`,
    )
    const shot = await page.send("Page.captureScreenshot", { format: "png", clip: { ...r, scale: 1 } })
    writeFileSync(join(out, `${name}.png`), Buffer.from(shot.data, "base64"))
    await page.send("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: false })
    await sleep(250)
  }
  const load = async (viewport, theme) => {
    await page.send("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: false })
    // A fresh document each time: navigating to the same URL with a fragment would keep the old one.
    await page.send("Page.navigate", { url: "about:blank" })
    await until("document.readyState === 'complete' && location.href === 'about:blank'", "blank page")
    await page.send("Page.navigate", { url: `${base}/gallery.html?${theme.query}#display` })
    await until(`!!document.querySelector('[data-testid="diff-view-inline"] [data-slot="diff-line"]')`, "diff fixture renders")
    // As in dialog-body.mjs: the dialog is portalled to <body>, outside the gallery's palette wrapper,
    // so the document root carries the palette, as it does in an app.
    const rooted = await ev(`(()=>{const w=document.querySelector('[data-gallery-section]')?.closest('[data-palette]'); if(!w) return null
      const r=document.documentElement
      for(const n of [...w.style]) if(n.startsWith('--')) r.style.setProperty(n,w.style.getPropertyValue(n))
      r.dataset.palette=w.dataset.palette; r.classList.toggle('dark',w.classList.contains('dark')); r.style.colorScheme=w.style.colorScheme
      return w.dataset.palette})()`)
    if (!rooted) throw new Error("Gallery palette wrapper not found")
    await ev("document.fonts.ready.then(()=>true)")
    await sleep(200)
  }

  // The detectors, against controls: a clean copy passes; a copy given a scroller, an unmarked changed
  // line and a selectable number fails each of those, so a pass below is not a blind detector.
  await load(viewports[0], themes[0])
  const controls = await ev(`(()=>{
    const inspect=${inspect.toString()}
    const view=document.querySelector('[data-testid="diff-view-inline"]')
    const make=()=>{const c=view.cloneNode(true); c.removeAttribute('data-testid'); view.parentElement.appendChild(c); return c}
    const clean=make(); const good=inspect(clean, document.documentElement); clean.remove()
    const broken=make()
    const scroller=document.createElement('div'); scroller.style.cssText='overflow:auto;height:20px'; scroller.innerHTML='<div style="height:80px">tall</div>'
    broken.querySelector('[data-slot="diff-file"]').appendChild(scroller)
    const add=broken.querySelector('[data-slot="diff-line"][data-op="add"]')
    add.querySelector('[data-slot="diff-line-marker"]').remove(); const n=add.querySelector('[data-slot="diff-line-number"]'); n.style.userSelect='text'
    const wide=document.createElement('div'); wide.style.cssText='width:4000px;height:2px'; broken.appendChild(wide)
    const bad=inspect(broken, document.documentElement); broken.remove()
    return {good:{scrollers:good.scrollers.length,unmarked:good.unmarked.length,outside:good.outside.length}, bad:{scrollers:bad.scrollers.length,unmarked:bad.unmarked.length,outside:bad.outside.length}}
  })()`)
  check("control: a clean copy has no scroller, no unmarked line, nothing outside", !controls.good.scrollers && !controls.good.unmarked && !controls.good.outside, controls.good)
  check("control: a broken copy's scroller, unmarked line and overflow are each caught", controls.bad.scrollers > 0 && controls.bad.unmarked > 0 && controls.bad.outside > 0, controls.bad)

  const report = { controls, runs: {} }
  for (const theme of themes)
    for (const viewport of viewports) {
      const key = `${theme.name}/${viewport.width}`
      const c = (name, ok, detail) => check(`${key}: ${name}`, ok, detail)
      const run = (report.runs[key] = {})
      await load(viewport, theme)

      // Inline, in the page.
      c(
        "the specimen is inside the Display section the rendered audit measures",
        await ev(`!!document.querySelector('[data-gallery-section="display"] [data-testid="diff-view-inline"]')`),
      )
      const inline = (run.inline = await measure('[data-testid="diff-view-inline"]', "document.documentElement"))
      const pageBox = (run.page = await ev(
        `({scrollWidth:document.scrollingElement.scrollWidth, clientWidth:document.scrollingElement.clientWidth, sectionScrollWidth:document.querySelector('[data-gallery-section="display"]').scrollWidth, sectionWidth:document.querySelector('[data-gallery-section="display"]').clientWidth})`,
      ))
      c(
        "no horizontal page overflow",
        pageBox.scrollWidth <= pageBox.clientWidth + 1 && pageBox.sectionScrollWidth <= pageBox.sectionWidth + 1,
        pageBox,
      )
      c("no scroller inside the diff view", inline.scrollers.length === 0, inline.scrollers)
      c("nothing inside the diff view overflows its box sideways", inline.clipped.length === 0, inline.clipped)
      c("nothing inside the diff view crosses the viewport's edges", inline.outside.length === 0, inline.outside)
      c("every added and removed line has a +/− marker with alternative text and its line number; numbers and markers are not selectable", inline.unmarked.length === 0, inline.unmarked)
      c("files in order with their status", inline.files.map((f) => f.status).join() === FIXTURE.statuses.join(), inline.files.map((f) => f.status))
      const words = { added: "Added", removed: "Removed", modified: "Modified", moved: "Moved" }
      c("each header names its status in a word", inline.files.every((f) => f.header.includes(words[f.status])), inline.files.map((f) => f.header))
      c("moved file's header shows old and new path", /tools\.yaml.*tools\/allowed\.yaml/.test(inline.files[3].header), inline.files[3].header)
      const gaps = inline.files[0].gaps
      c("collapsed context: the modified file's gaps before, between and after its hunks", gaps.map((g) => g.lines).join() === FIXTURE.gaps.join(), gaps)
      c("each gap row says how many unchanged lines", gaps.every((g) => g.text === `${g.lines} unchanged line${g.lines === 1 ? "" : "s"}`), gaps)
      for (const [i, text] of Object.entries(FIXTURE.summaries))
        c(`file ${i} is a one-line summary`, inline.files[i].summary === text && inline.files[i].lines === 0, inline.files[i])
      c("added file is all add lines", inline.files[1].lines === 4, inline.files[1])
      const long = inline.files[4]
      c("the long unbroken line wraps", long.wrapped >= 1, long)
      c(
        "wrapped lines hang: each continuation starts one indent (16px) right of its first line",
        long.hanging.length > 0 && long.hanging.every((x) => x === 16),
        long.hanging,
      )
      c("one text column and one number column per file (gutter aligned, wrapped or not)", inline.files.filter((f) => f.lines).every((f) => f.textColumns === 1 && f.numberColumns === 1), inline.files.map((f) => [f.textColumns, f.numberColumns]))

      // Copying the first file's code leaves out numbers and markers.
      const copied = (run.copied = await ev(`(()=>{const h=document.querySelector('[data-testid="diff-view-inline"] [data-slot="diff-hunks"]'); const s=getSelection(); s.removeAllRanges(); const r=document.createRange(); r.selectNodeContents(h); s.addRange(r); const t=s.toString(); s.removeAllRanges(); return t})()`))
      const copiedLines = copied.split("\n").filter((l) => l.trim())
      c("copied code has the code (positive control)", copied.includes("max_steps: 20") && copied.includes("max_cost_usd: 2"), copied.slice(0, 200))
      c(
        "copied code has no line numbers, +/− markers or gap rows",
        copiedLines.every((l) => !/^\s*\d/.test(l) && !/^[+−]/.test(l) && !/unchanged lines?$/.test(l)),
        copiedLines.slice(0, 12),
      )

      // What assistive tech is given: the markers' alternative text, once per changed line.
      if (theme.name === "dark" && viewport.width === 1280) {
        const { nodes } = await page.send("Accessibility.getFullAXTree")
        const named = (n) => nodes.filter((x) => x.name?.value === n && !x.ignored).length
        const counts = await ev(`({add:document.querySelectorAll('[data-testid="diff-view-inline"] [data-op="add"]').length, remove:document.querySelectorAll('[data-testid="diff-view-inline"] [data-op="remove"]').length})`)
        run.ax = { added: named("Added line"), removed: named("Removed line"), ...counts }
        // The inline view and the dialog's (not open yet) share the fixture; only the inline one is in the tree.
        c("assistive tech reads 'Added line' for each added line", run.ax.added === counts.add, run.ax)
        c("assistive tech reads 'Removed line' for each removed line", run.ax.removed === counts.remove, run.ax)
      }
      await shotOf(`${theme.name}-${viewport.width}-inline`, '[data-testid="diff-view-inline"]', viewport)
      await load(viewport, theme)

      // In a dialog: only the DialogBody scrolls.
      await ev(`(()=>{const t=document.querySelector('[data-testid="diff-dialog-trigger"]'); t.scrollIntoView({block:"center"}); t.click(); return true})()`)
      await until(`!!document.querySelector('[data-testid="diff-dialog"][data-open]')`, `${key}: dialog opens`)
      await sleep(350)
      const dialog = (run.dialog = await measure(
        '[data-testid="diff-dialog"] [data-slot="diff-view"]',
        `document.querySelector('[data-testid="diff-dialog"] [data-slot="dialog-body"]')`,
      ))
      const box = (run.dialogBox = await ev(`(()=>{const p=document.querySelector('[data-testid="diff-dialog"]'); const b=p.querySelector('[data-slot="dialog-body"]'); const first=b.querySelector('[data-slot="diff-line"][data-op="remove"], [data-slot="diff-line"][data-op="add"]')
        const scrollers=[p,...p.querySelectorAll('*')].filter(el=>{const s=getComputedStyle(el); return (['auto','scroll'].includes(s.overflowY)&&el.scrollHeight>el.clientHeight+1)||(['auto','scroll'].includes(s.overflowX)&&el.scrollWidth>el.clientWidth+1)}).map(el=>el.dataset.slot??el.tagName)
        const br=b.getBoundingClientRect(), fr=first.getBoundingClientRect(), pr=p.getBoundingClientRect()
        return {scrollers, bodyOverflows:b.scrollHeight>b.clientHeight+1, bodyScrollWidth:b.scrollWidth, bodyWidth:b.clientWidth, firstChangeVisible: fr.top>=br.top&&fr.bottom<=br.bottom, popupInViewport: pr.left>=0&&pr.right<=innerWidth&&pr.top>=0&&pr.bottom<=innerHeight, pageScrollWidth:document.scrollingElement.scrollWidth, pageWidth:document.scrollingElement.clientWidth}})()`))
      c("dialog: the DialogBody is the only scroller", box.scrollers.length === 1 && box.scrollers[0] === "dialog-body" && box.bodyOverflows, box)
      c("dialog: no scroller inside the diff view", dialog.scrollers.length === 0, dialog.scrollers)
      c("dialog: nothing overflows the body sideways", box.bodyScrollWidth <= box.bodyWidth + 1 && dialog.outside.length === 0 && dialog.clipped.length === 0, { box, outside: dialog.outside, clipped: dialog.clipped })
      c("dialog: the first changed line is in view on open", box.firstChangeVisible, box)
      c("dialog: the popup fits the viewport; no page overflow", box.popupInViewport && box.pageScrollWidth <= box.pageWidth + 1, box)
      c("dialog: every changed line is marked", dialog.unmarked.length === 0, dialog.unmarked)
      const shot = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, `${theme.name}-${viewport.width}-dialog.png`), Buffer.from(shot.data, "base64"))
      // Scrolled to the long line: it wraps inside the body.
      await ev(`(()=>{const f=document.querySelectorAll('[data-testid="diff-dialog"] [data-slot="diff-file"]')[4]; f.scrollIntoView({block:"start"}); return true})()`)
      await sleep(150)
      const scrolled = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, `${theme.name}-${viewport.width}-dialog-scrolled.png`), Buffer.from(scrolled.data, "base64"))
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
  await stopAndRemove([browser, vite], temp)
}
if (failures.length) {
  console.error(`diff view: ${failures.length} failed of ${checks.length}\n${failures.join("\n")}`)
  process.exitCode = 1
} else console.log(`diff view: ${checks.length} checks pass; report ${join(out, "report.json")}`)
