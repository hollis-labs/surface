#!/usr/bin/env node
/** DiffView in the gallery (Display, "Diff"): on the page, in a Card, in a narrow container and inside a
 * Dialog with a DialogBody, at 1280 and 390, in dark and light. Checks that:
 * - the view draws no surface and makes no scroller of its own (the page or the DialogBody scrolls), and
 *   nothing overflows sideways at 390;
 * - every added and removed line is marked by more than its tint: a +/− with alternative text, and its line
 *   number, both in the tone colour; the text stays in the foreground colour (no syntax colouring, no
 *   strikethrough) and holds 4.5:1 on its tinted row, composited over the surface it actually sits on;
 * - collapsed context names its count; "\ No newline at end of file" follows its line; a note shows;
 * - wrapped lines continue under the text; a narrow container shows one number column (new, or old for a
 *   removed line); a long path keeps the file name and shortens its directories with an ellipsis;
 * - copying code leaves out numbers, markers and the quiet rows.
 * Each detector runs against a broken control first. Starts its own gallery server.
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
// The gallery fixture (web/src/gallery/diff.tsx).
const FIXTURE = {
  statuses: ["modified", "added", "removed", "moved", "modified", "modified", "added"],
  gaps: [3, 20, 4],
  summaries: { 5: "Binary file, not shown", 6: "Too large to show: 48,210 lines" },
  note: "Only editable fields shown",
  movedPath: "agents/reviewer/definitions/review-stage/tool-permissions/allowed-tools.yaml",
}
const NARROW = 448 // 28rem: under it, one number column (the component's container query)
const MIN_CONTRAST = 4.5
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
  const tag = (el) => `${el.tagName.toLowerCase()}[data-slot=${el.dataset.slot ?? ""}]`
  // Colours as the browser draws them: painted on a 1x1 canvas and read back as sRGB bytes.
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  const rgba = (color) => {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = "rgba(0,0,0,0)"
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
    return [...ctx.getImageData(0, 0, 1, 1).data]
  }
  /** The surface under el: its background and every one behind it, composited from the first opaque one. */
  const surface = (el) => {
    const layers = []
    let opaque = false
    for (let e = el; e; e = e.parentElement) {
      const bg = getComputedStyle(e).backgroundColor
      if (rgba(bg)[3] > 0) layers.push(bg)
      if (rgba(bg)[3] === 255) {
        opaque = true
        break
      }
    }
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, 1, 1)
    for (const layer of layers.reverse()) {
      ctx.fillStyle = layer
      ctx.fillRect(0, 0, 1, 1)
    }
    return { rgb: [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3), layers: layers.length, opaque }
  }
  const over = (color, bg) => {
    ctx.fillStyle = `rgb(${bg.join(",")})`
    ctx.fillRect(0, 0, 1, 1)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const lum = (rgb) =>
    rgb
      .map((v) => v / 255)
      .map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100
  }
  const visible = (el) => getComputedStyle(el).display !== "none"

  const all = [view, ...view.querySelectorAll("*")]
  const scrollers = all
    .filter((el) => {
      const s = getComputedStyle(el)
      return ["auto", "scroll"].includes(s.overflowX) || ["auto", "scroll"].includes(s.overflowY)
    })
    .map(tag)
  // Text cut short on purpose (a path's directories) is not overflow.
  const clipped = all
    .filter(
      (el) =>
        el.scrollWidth > el.clientWidth + 1 &&
        getComputedStyle(el).display !== "inline" &&
        getComputedStyle(el).textOverflow !== "ellipsis",
    )
    .map((el) => `${tag(el)} ${el.scrollWidth}>${el.clientWidth}`)
  const b = bound.getBoundingClientRect()
  const outside = all
    .filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1)
    })
    .map(tag)
  // The component's own surfaces: none. A file's top hairline is its one border.
  const surfaces = all
    .filter((el) => {
      const s = getComputedStyle(el)
      const tinted = el.dataset.slot === "diff-line" && el.dataset.op !== "context"
      const borders = ["Top", "Right", "Bottom", "Left"].filter(
        (side) => Number.parseFloat(s[`border${side}Width`]) > 0 && !(side === "Top" && el.dataset.slot === "diff-file"),
      )
      return (!tinted && rgba(s.backgroundColor)[3] > 0) || borders.length > 0 || s.boxShadow !== "none"
    })
    .map(tag)

  const foreground = getComputedStyle(view.querySelector('[data-slot="diff-line"][data-op="context"] [data-slot="diff-line-text"]') ?? view).color
  const unmarked = []
  const contrast = []
  const columns = new Set()
  for (const line of view.querySelectorAll('[data-slot="diff-line"]')) {
    const op = line.dataset.op
    const marker = line.querySelector(':scope > [data-slot="diff-line-marker"]')
    const text = line.querySelector(':scope > [data-slot="diff-line-text"]')
    const content = marker ? getComputedStyle(marker, "::before").content : "none"
    const numbers = [...line.querySelectorAll(':scope > [data-slot="diff-line-number"]')]
    const shown = numbers.filter(visible)
    columns.add(shown.length)
    const byside = Object.fromEntries(numbers.map((n) => [n.dataset.side, n]))
    const want = { add: ['"+"', '"Added line"', "new"], remove: ['"−"', '"Removed line"', "old"] }[op]
    const problem = (why) => unmarked.push({ op, why, text: text?.textContent.slice(0, 40) })
    if (want) {
      if (!(content.includes(want[0]) && content.includes(want[1]))) problem(`marker ${content}`)
      const own = byside[want[2]]
      if (!own || !visible(own) || !/^\d+$/.test(own.textContent.trim())) problem("no line number")
      // The state's colour is on the marker and the number, at full strength, not on the text.
      const tone = marker ? getComputedStyle(marker).color : foreground
      if (own && getComputedStyle(own).color !== tone) problem(`number ${getComputedStyle(own).color} is not the tone ${tone}`)
      if (rgba(tone)[3] !== 255 || tone === foreground) problem(`tone ${tone}`)
    } else if (!(content === "none" || content === "normal")) problem(`context marker ${content}`)
    if (text && getComputedStyle(text).color !== foreground) problem(`text colour ${getComputedStyle(text).color}`)
    if (text && getComputedStyle(text).textDecorationLine !== "none") problem("text decoration")
    for (const part of [...numbers, marker].filter(Boolean))
      if (getComputedStyle(part).userSelect !== "none") problem(`selectable ${part.dataset.slot}`)
    // One number in a narrow container: the new one, or the old one for a removed line.
    if (shown.length === 1 && shown[0].dataset.side !== (op === "remove" ? "old" : "new")) problem(`shows ${shown[0].dataset.side}`)
    if (want && text && marker) {
      const bg = surface(line)
      const fg = over(getComputedStyle(text).color, bg.rgb)
      const number = over(getComputedStyle(marker).color, bg.rgb)
      contrast.push({ op, text: ratio(fg, bg.rgb), tone: ratio(number, bg.rgb), bg: bg.rgb, opaque: bg.opaque })
    }
  }
  const files = [...view.querySelectorAll('[data-slot="diff-file"]')].map((file) => {
    const texts = [...file.querySelectorAll('[data-slot="diff-line-text"]')]
    const lefts = new Set(texts.map((t) => Math.round(t.getBoundingClientRect().left)))
    const lh = texts[0] ? Number.parseFloat(getComputedStyle(texts[0]).lineHeight) : 0
    const wrapped = texts.filter((t) => t.getBoundingClientRect().height > lh * 1.5)
    // A wrapped line continues under its text: each later line box starts under the first character
    // after the line's indentation (the text column's edge when it has none), never under the gutter.
    const hanging = wrapped.map((t) => {
      const node = t.firstChild
      const range = document.createRange()
      range.selectNodeContents(t)
      const rects = [...range.getClientRects()].filter((r) => r.width > 0)
      const top = Math.min(...rects.map((r) => r.top))
      const lead = /^[ \t]*/.exec(node.textContent)[0].length
      const first = document.createRange()
      first.setStart(node, lead)
      first.setEnd(node, lead + 1)
      const at = first.getBoundingClientRect().left
      return Math.round(Math.min(...rects.filter((r) => r.top >= top + 2).map((r) => r.left)) - at)
    })
    const header = file.querySelector('[data-slot="diff-file-header"]')
    const paths = [...file.querySelectorAll('[data-slot="diff-path"]')].filter((p) => p.querySelector('[data-slot="diff-path-name"]').getClientRects().length > 0).map((p) => {
      const dir = p.querySelector('[data-slot="diff-path-dir"]')
      const name = p.querySelector('[data-slot="diff-path-name"]')
      const nr = name.getBoundingClientRect(),
        hr = header.getBoundingClientRect()
      return {
        from: p.hasAttribute("data-from"),
        title: p.title,
        shortened: !!dir && dir.scrollWidth > dir.clientWidth + 1,
        ellipsis:
          (!dir || getComputedStyle(dir).textOverflow === "ellipsis") &&
          (name.scrollWidth <= name.clientWidth + 1 || getComputedStyle(name).textOverflow === "ellipsis"),
        nameWhole: name.scrollWidth <= name.clientWidth + 1 && nr.left >= hr.left - 1 && nr.right <= hr.right + 1,
      }
    })
    const headerLeading = Number.parseFloat(getComputedStyle(header).lineHeight)
    return {
      status: file.dataset.status,
      label: file.getAttribute("aria-label"),
      header: header?.textContent ?? "",
      oneRow: header.getBoundingClientRect().height <= headerLeading * 1.5,
      paths,
      note: file.querySelector('[data-slot="diff-file-note"]')?.textContent ?? null,
      from: (() => {
        const f = file.querySelector('[data-slot="diff-file-from"]')
        return f && getComputedStyle(f).display !== "none" ? f.textContent : null
      })(),
      gaps: [...file.querySelectorAll('[data-slot="diff-gap"]')].map((g) => ({
        lines: Number(g.dataset.lines),
        text: g.textContent.trim(),
        selectable: getComputedStyle(g).userSelect !== "none",
      })),
      noNewline: [...file.querySelectorAll('[data-slot="diff-no-newline"]')].map((n) => ({
        text: n.textContent.trim(),
        after: n.previousElementSibling?.querySelector('[data-slot="diff-line-text"]')?.textContent ?? null,
        selectable: getComputedStyle(n).userSelect !== "none",
      })),
      summary: file.querySelector('[data-slot="diff-file-summary"]')?.textContent ?? null,
      textColumns: lefts.size,
      wrapped: wrapped.length,
      hanging,
      lines: file.querySelectorAll('[data-slot="diff-line"]').length,
    }
  })
  return {
    width: view.clientWidth,
    scrollers,
    clipped,
    outside,
    surfaces,
    unmarked,
    contrast,
    columns: [...columns],
    files,
    height: view.getBoundingClientRect().height,
  }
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

  // The detectors, against controls: a clean copy passes; a broken copy fails each check.
  await load(viewports[0], themes[0])
  const controls = await ev(`(()=>{
    const inspect=${inspect.toString()}
    const view=document.querySelector('[data-testid="diff-view-inline"]')
    const make=()=>{const c=view.cloneNode(true); c.removeAttribute('data-testid'); view.parentElement.appendChild(c); return c}
    const sum=(r)=>({scrollers:r.scrollers.length,unmarked:r.unmarked.length,outside:r.outside.length,surfaces:r.surfaces.length,lowContrast:r.contrast.filter(c=>c.text<${MIN_CONTRAST}).length,minContrast:Math.min(...r.contrast.map(c=>c.text))})
    const clean=make(); const good=sum(inspect(clean, document.documentElement)); clean.remove()
    const broken=make()
    const scroller=document.createElement('div'); scroller.style.cssText='overflow:auto;height:20px'; scroller.innerHTML='<div style="height:80px">tall</div>'
    broken.querySelector('[data-slot="diff-file"]').appendChild(scroller)
    const add=broken.querySelector('[data-slot="diff-line"][data-op="add"]')
    add.querySelector('[data-slot="diff-line-marker"]').remove(); add.querySelector('[data-slot="diff-line-number"]').style.userSelect='text'
    // Text the colour of its row: the contrast check must catch it.
    const rem=broken.querySelector('[data-slot="diff-line"][data-op="remove"] [data-slot="diff-line-text"]'); rem.style.color='transparent'
    broken.querySelector('[data-slot="diff-hunks"]').style.background='gray'
    const wide=document.createElement('div'); wide.style.cssText='width:4000px;height:2px'; broken.appendChild(wide)
    const bad=sum(inspect(broken, document.documentElement)); broken.remove()
    return {good, bad}
  })()`)
  check(
    "control: a clean copy has no scroller, surface, unmarked line, overflow or low contrast",
    !controls.good.scrollers && !controls.good.unmarked && !controls.good.outside && !controls.good.surfaces && !controls.good.lowContrast,
    controls.good,
  )
  check(
    "control: a broken copy's scroller, surface, unmarked line, overflow and low-contrast text are each caught",
    controls.bad.scrollers > 0 && controls.bad.unmarked > 0 && controls.bad.outside > 0 && controls.bad.surfaces > 0 && controls.bad.lowContrast > 0,
    controls.bad,
  )

  const report = { controls, runs: {}, contrast: {} }
  const views = {
    page: ['[data-testid="diff-view-inline"]', "document.documentElement"],
    card: ['[data-testid="diff-view-card"]', "document.documentElement"],
    narrow: ['[data-testid="diff-view-narrow"]', "document.documentElement"],
  }
  for (const theme of themes)
    for (const viewport of viewports) {
      const key = `${theme.name}/${viewport.width}`
      const c = (name, ok, detail) => check(`${key}: ${name}`, ok, detail)
      const run = (report.runs[key] = {})
      await load(viewport, theme)
      c(
        "the specimens are inside the Display section the rendered audit measures",
        await ev(`document.querySelectorAll('[data-gallery-section="display"] [data-slot="diff-view"][data-testid]').length === 3`),
      )
      const pageBox = (run.page = await ev(
        `({scrollWidth:document.scrollingElement.scrollWidth, clientWidth:document.scrollingElement.clientWidth, sectionScrollWidth:document.querySelector('[data-gallery-section="display"]').scrollWidth, sectionWidth:document.querySelector('[data-gallery-section="display"]').clientWidth})`,
      ))
      c(
        "no horizontal page overflow",
        pageBox.scrollWidth <= pageBox.clientWidth + 1 && pageBox.sectionScrollWidth <= pageBox.sectionWidth + 1,
        pageBox,
      )

      /** The checks every placement shares. */
      const common = (where, m) => {
        c(`${where}: no scroller inside the diff view`, m.scrollers.length === 0, m.scrollers)
        c(`${where}: no surface, border or shadow of its own (a file's top hairline aside)`, m.surfaces.length === 0, m.surfaces)
        c(`${where}: nothing overflows its box sideways`, m.clipped.length === 0, m.clipped)
        c(`${where}: nothing crosses its bounds`, m.outside.length === 0, m.outside)
        c(
          `${where}: every changed line has a +/− with alternative text and its number in the tone colour; text in the foreground colour, undecorated; numbers and markers not selectable`,
          m.unmarked.length === 0,
          m.unmarked,
        )
        const low = m.contrast.filter((x) => x.text < MIN_CONTRAST || !x.opaque)
        c(`${where}: changed lines' text holds ${MIN_CONTRAST}:1 on its tinted row over the real surface`, m.contrast.length > 0 && low.length === 0, low.length ? low : Math.min(...m.contrast.map((x) => x.text)))
        const want = m.width < NARROW ? 1 : 2
        c(`${where}: ${want} number column${want > 1 ? "s" : ""} at ${m.width}px`, m.columns.length === 1 && m.columns[0] === want, m.columns)
        c(`${where}: each file's header is one row`, m.files.every((f) => f.oneRow), m.files.map((f) => [f.header, f.oneRow]))
        c(
          `${where}: every path has an ellipsis where it shortens and the full path as its tooltip; every file name (old and new) is whole`,
          m.files.every((f) => f.paths.every((p) => p.nameWhole && p.ellipsis && p.title)),
          m.files.map((f) => f.paths),
        )
        c(`${where}: one text column per file`, m.files.filter((f) => f.lines).every((f) => f.textColumns === 1), m.files.map((f) => f.textColumns))
        const r = (report.contrast[`${key}/${where}`] = {
          textMin: Math.min(...m.contrast.map((x) => x.text)),
          toneMin: Math.min(...m.contrast.map((x) => x.tone)),
          lines: m.contrast.length,
        })
        return r
      }

      for (const [where, [selector, bound]] of Object.entries(views)) {
        const m = (run[where] = await measure(selector, bound))
        common(where, m)
      }
      const inline = run.page
      c("files in order with their status", inline.files.map((f) => f.status).join() === FIXTURE.statuses.join(), inline.files.map((f) => f.status))
      const words = { added: "Added", removed: "Removed", modified: "Modified", moved: "Moved" }
      c("each header names its status in a word", inline.files.every((f) => f.header.includes(words[f.status])), inline.files.map((f) => f.header))
      c(
        "moved file: old and new path in the header and in its accessible name",
        /tools\.yaml.*allowed-tools\.yaml/.test(inline.files[3].header) && inline.files[3].label === `Moved: agents/reviewer/tools.yaml to ${FIXTURE.movedPath}`,
        [inline.files[3].header, inline.files[3].label],
      )
      const movedNarrow = run.narrow.files.find((f) => f.status === "moved")
      c(
        "narrow: a move's old path is a line under the header, whole",
        movedNarrow?.from === "fromagents/reviewer/tools.yaml" && movedNarrow.paths.length === 2,
        movedNarrow?.from,
      )
      c(
        "narrow: the long moved path shortens in the middle (directories cut with an ellipsis, file name whole)",
        (() => {
          const p = movedNarrow?.paths.find((x) => x.title === FIXTURE.movedPath)
          return p?.shortened && p.nameWhole && p.ellipsis
        })(),
        movedNarrow?.paths,
      )
      const gaps = inline.files[0].gaps
      c("collapsed context: the modified file's gaps before, between and after its hunks", gaps.map((g) => g.lines).join() === FIXTURE.gaps.join(), gaps)
      c(
        "each gap is a quiet line saying how many unchanged lines, not copied",
        gaps.every((g) => g.text === `${g.lines} unchanged line${g.lines === 1 ? "" : "s"}` && !g.selectable),
        gaps,
      )
      c("the note shows under the header", inline.files[0].note === FIXTURE.note, inline.files[0].note)
      c(
        "no newline at end of file: a quiet row after the removed file's last line, not copied",
        inline.files[2].noNewline.length === 1 &&
          inline.files[2].noNewline[0].text === "\\ No newline at end of file" &&
          inline.files[2].noNewline[0].after === "Reply in Markdown." &&
          !inline.files[2].noNewline[0].selectable,
        inline.files[2].noNewline,
      )
      for (const [i, text] of Object.entries(FIXTURE.summaries))
        c(`file ${i} is a one-line summary`, inline.files[i].summary === text && inline.files[i].lines === 0, inline.files[i])
      c("added file is all add lines", inline.files[1].lines === 4, inline.files[1])
      const long = inline.files[4]
      c("the long unbroken line wraps", long.wrapped >= 1, long)
      c(
        "wrapped lines continue under the line's first character after its indentation",
        long.hanging.length > 0 && long.hanging.every((x) => Math.abs(x) <= 1),
        long.hanging,
      )
      const indented = inline.files[0].hanging
      c(
        "an indented line that wraps continues under its first character, too (390: the agent.yaml lines)",
        viewport.width > 400 || (indented.length > 0 && indented.every((x) => Math.abs(x) <= 1)),
        indented,
      )

      // Copying a file's code leaves out numbers, markers and quiet rows.
      const copy = (selector) =>
        ev(`(()=>{const h=document.querySelector(${JSON.stringify(selector)}); const s=getSelection(); s.removeAllRanges(); const r=document.createRange(); r.selectNodeContents(h); s.addRange(r); const t=s.toString(); s.removeAllRanges(); return t})()`)
      const copied = (run.copied = await copy('[data-testid="diff-view-inline"] [data-slot="diff-hunks"]'))
      const copiedRemoved = await copy('[data-testid="diff-view-inline"] [data-slot="diff-file"]:nth-child(3) [data-slot="diff-hunks"]')
      const copiedLines = `${copied}\n${copiedRemoved}`.split("\n").filter((l) => l.trim())
      c("copied code has the code (positive control)", copied.includes("max_steps: 20") && copiedRemoved.includes("Reply in Markdown."), copiedLines.slice(0, 6))
      c(
        "copied code has no line numbers, +/− markers or quiet rows",
        copiedLines.every((l) => !/^\s*\d/.test(l) && !/^[+−]/.test(l) && !/unchanged lines?$|No newline/.test(l)),
        copiedLines.slice(0, 12),
      )

      // What assistive tech is given: the markers' alternative text, once per changed line, in reading order.
      if (viewport.width === 1280) {
        const { nodes } = await page.send("Accessibility.getFullAXTree")
        const named = (n) => nodes.filter((x) => x.name?.value === n && !x.ignored).length
        const counts = await ev(
          `({add:document.querySelectorAll('[data-slot="diff-view"] [data-op="add"]').length, remove:document.querySelectorAll('[data-slot="diff-view"] [data-op="remove"]').length})`,
        )
        run.ax = { added: named("Added line"), removed: named("Removed line"), ...counts }
        c("assistive tech reads 'Added line' for each added line", run.ax.added === counts.add && counts.add > 0, run.ax)
        c("assistive tech reads 'Removed line' for each removed line", run.ax.removed === counts.remove && counts.remove > 0, run.ax)
        // Reading order: number, then state, then text.
        const order = await ev(`(()=>{const l=document.querySelector('[data-testid="diff-view-inline"] [data-op="add"]'); return [...l.children].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.dataset.slot+(e.dataset.side?':'+e.dataset.side:'')).join(' ')})()`)
        c("reading order is line number, state, text", order === "diff-line-number:old diff-line-number:new diff-line-marker diff-line-text", order)
      }
      await shotOf(`${theme.name}-${viewport.width}-inline`, '[data-testid="diff-view-inline"]', viewport)
      await shotOf(`${theme.name}-${viewport.width}-card`, '[data-testid="diff-view-card"]', viewport)
      await shotOf(`${theme.name}-${viewport.width}-narrow`, '[data-testid="diff-view-narrow"]', viewport)
      await load(viewport, theme)

      // In a dialog: only the DialogBody scrolls.
      await ev(`(()=>{const t=document.querySelector('[data-testid="diff-dialog-trigger"]'); t.scrollIntoView({block:"center"}); t.click(); return true})()`)
      await until(`!!document.querySelector('[data-testid="diff-dialog"][data-open]')`, `${key}: dialog opens`)
      await sleep(350)
      const dialog = (run.dialog = await measure(
        '[data-testid="diff-dialog"] [data-slot="diff-view"]',
        `document.querySelector('[data-testid="diff-dialog"] [data-slot="dialog-body"]')`,
      ))
      common("dialog", dialog)
      const box = (run.dialogBox = await ev(`(()=>{const p=document.querySelector('[data-testid="diff-dialog"]'); const b=p.querySelector('[data-slot="dialog-body"]'); const first=b.querySelector('[data-slot="diff-line"][data-op="remove"], [data-slot="diff-line"][data-op="add"]')
        const scrollers=[p,...p.querySelectorAll('*')].filter(el=>{const s=getComputedStyle(el); return (['auto','scroll'].includes(s.overflowY)&&el.scrollHeight>el.clientHeight+1)||(['auto','scroll'].includes(s.overflowX)&&el.scrollWidth>el.clientWidth+1)}).map(el=>el.dataset.slot??el.tagName)
        const br=b.getBoundingClientRect(), fr=first.getBoundingClientRect(), pr=p.getBoundingClientRect()
        return {scrollers, bodyOverflows:b.scrollHeight>b.clientHeight+1, bodyScrollWidth:b.scrollWidth, bodyWidth:b.clientWidth, firstChangeVisible: fr.top>=br.top&&fr.bottom<=br.bottom, popupInViewport: pr.left>=0&&pr.right<=innerWidth&&pr.top>=0&&pr.bottom<=innerHeight, pageScrollWidth:document.scrollingElement.scrollWidth, pageWidth:document.scrollingElement.clientWidth}})()`))
      c("dialog: the DialogBody is the only scroller", box.scrollers.length === 1 && box.scrollers[0] === "dialog-body" && box.bodyOverflows, box)
      c("dialog: nothing overflows the body sideways", box.bodyScrollWidth <= box.bodyWidth + 1, box)
      c("dialog: the first changed line is in view on open", box.firstChangeVisible, box)
      c("dialog: the popup fits the viewport; no page overflow", box.popupInViewport && box.pageScrollWidth <= box.pageWidth + 1, box)
      const shot = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, `${theme.name}-${viewport.width}-dialog.png`), Buffer.from(shot.data, "base64"))
      // Scrolled to the long line: it wraps inside the body.
      await ev(`(()=>{const f=document.querySelectorAll('[data-testid="diff-dialog"] [data-slot="diff-file"]')[3]; f.scrollIntoView({block:"start"}); return true})()`)
      await sleep(150)
      const scrolled = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, `${theme.name}-${viewport.width}-dialog-scrolled.png`), Buffer.from(scrolled.data, "base64"))
    }
  // The lowest contrast measured, per theme.
  report.contrastMin = Object.fromEntries(
    themes.map((t) => {
      const runs = Object.entries(report.contrast).filter(([k]) => k.startsWith(`${t.name}/`))
      return [t.name, { text: Math.min(...runs.map(([, v]) => v.textMin)), tone: Math.min(...runs.map(([, v]) => v.toneMin)) }]
    }),
  )
  console.log(`diff view: lowest contrast of changed lines' text (and of their +/− and number): ${JSON.stringify(report.contrastMin)}`)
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
