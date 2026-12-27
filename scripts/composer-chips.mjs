#!/usr/bin/env node
/** Known references in the owner's message: chips in the composer and in the sent turn, never a
 * change to the text. Drives the gallery's chat/composer-chips specimen (the registry's
 * PromptInputTextarea marks with the page's useComposerChips) in headless Chrome at 1280 and 390,
 * Parchment light and dark, and checks:
 * - the marks' mirror has the textarea's box, type and wrapping (no style differs, same scroll
 *   height), with plain, multi-line and composed (IME) text;
 * - Backspace just after a chip keeps it as text (the text unchanged), a second Backspace deletes;
 * - Escape just after a paste keeps what it made as text; a paste is announced, so is the undo;
 * - what is sent is the base composer's text (the draft trimmed) and the sent turn says exactly that,
 *   byte for byte, with leading and trailing spaces, inner whitespace, tabs, CRLF, decomposed and
 *   composed Unicode; a reference kept as text stays text in the sent turn.
 *   node scripts/composer-chips.mjs [--out <dir>]
 */
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "./rendered-browser.mjs"

const root = resolve(import.meta.dirname, "..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-composer-chips") : process.argv[arg + 1])
const chrome =
  process.env.CHROME ||
  ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(
    existsSync,
  )
if (!chrome) throw new Error("No Chrome; set CHROME")
const temp = mkdtempSync(join(tmpdir(), "surface-composer-chips-"))
mkdirSync(out, { recursive: true })

const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  console.log(`${ok ? "ok" : "FAIL"}: ${name}${ok || detail === undefined ? "" : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(name)
}

let vite, browser, page
try {
  const port = await freePort(),
    cdp = await freePort()
  const galleryEnv = { ...process.env, GALLERY_OUT: join(temp, "site"), NODE_ENV: "development" }
  const viteCli = "node_modules/vite/bin/vite.js"
  const config = ["--config", "web/vite.gallery.config.ts"]
  execFileSync(process.execPath, [viteCli, "build", ...config], { cwd: root, env: galleryEnv, stdio: "ignore" })
  vite = spawn(process.execPath, [viteCli, "preview", ...config, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: root,
    env: galleryEnv,
    stdio: "ignore",
  })
  const base = `http://127.0.0.1:${port}`
  await waitFor(`${base}/gallery.html`)
  browser = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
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
  const ev = (s) => page.evaluate(s)
  const until = async (s, what, tries = 100) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(50)
    }
    throw new Error(`timed out: ${what}`)
  }
  const key = async (k, code = k, vk = { Backspace: 8, Escape: 27, Enter: 13 }[k]) => {
    const text = k === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, ...text })
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk })
  }
  const TA = `document.querySelector('[data-prompt-input-textarea]')`
  const value = () => ev(`${TA}.value`)
  const marks = () => ev(`[...document.querySelectorAll('[data-slot="prompt-input-mark"]')].map(m=>m.textContent)`)
  /** Set the draft as React sees it, the caret at the end. */
  const setDraft = async (text) => {
    await ev(`(()=>{const t=${TA}; const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
      set.call(t, ${JSON.stringify(text)}); t.dispatchEvent(new Event('input',{bubbles:true})); t.focus(); t.setSelectionRange(t.value.length,t.value.length); return true})()`)
    await sleep(80)
  }
  /** A real paste: the paste event (what the composer records), then the text inserted by the browser. */
  const paste = async (text) => {
    await ev(`(()=>{const t=${TA}; t.focus(); const d=new DataTransfer(); d.setData('text/plain', ${JSON.stringify(text)})
      t.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true})); return true})()`)
    await page.send("Input.insertText", { text })
    await sleep(120)
  }
  const aligned = (label) =>
    ev(`(()=>{const t=${TA}, m=document.querySelector('[data-slot="prompt-input-marks"]'); if(!m) return {missing:true}
      const props=['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','wordSpacing','lineHeight','paddingTop','paddingLeft','paddingBottom','tabSize','textIndent','boxSizing','borderTopWidth','borderLeftWidth']
      const a=getComputedStyle(t), b=getComputedStyle(m), diff={}
      for (const p of props) if (a[p]!==b[p]) diff[p]=[a[p],b[p]]
      const r1=t.getBoundingClientRect(), r2=m.getBoundingClientRect()
      const box=['x','y','width','height'].filter(k=>Math.abs(r1[k]-r2[k])>0.5)
      return {diff, box, scroll:[t.scrollHeight,m.scrollHeight,t.scrollTop,m.scrollTop]}})()`).then((r) => {
      const ok = !r.missing && !Object.keys(r.diff).length && !r.box.length && Math.abs(r.scroll[0] - r.scroll[1]) <= 1 && r.scroll[2] === r.scroll[3]
      check(`${label}: the marks' mirror matches the textarea (type, box, wrapping, scroll)`, ok, r)
    })

  for (const width of [1280, 390]) {
    for (const palette of ["parchment", "parchment-dark"]) {
      await page.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 })
      await page.navigate(`${base}/gallery.html?specimen=chat/composer-chips&palette=${palette}`)
      await until(`!!${TA}`, "the composer")
      await sleep(300)
      const at = `${width} ${palette}`
      const start = await value()
      check(`${at}: the fixture's references are chips`, (await marks()).length === 2, await marks())
      await aligned(`${at}: initial`)
      const r = await page.send("Page.captureScreenshot", { format: "png" })
      writeFileSync(join(out, `composer-${width}-${palette}.png`), Buffer.from(r.data, "base64"))
      if (palette !== "parchment") continue

      // Backspace just after the path chip keeps it as text; the text is untouched.
      const pathEnd = start.indexOf("ui.tsx:240") + "ui.tsx:240".length
      await ev(`(${TA}.focus(), ${TA}.setSelectionRange(${pathEnd},${pathEnd}), true)`)
      await key("Backspace")
      await sleep(80)
      check(`${at}: Backspace after a chip keeps it as text, the text unchanged`, (await value()) === start && (await marks()).length === 1, await marks())
      check(`${at}: the undo is announced`, (await ev(`document.querySelector('[role=status]').textContent`)).startsWith("Kept as text"))
      await key("Backspace")
      await sleep(80)
      check(`${at}: a second Backspace deletes a character`, (await value()) === start.slice(0, pathEnd - 1) + start.slice(pathEnd))

      // Escape just after a paste keeps what it made as text.
      await setDraft("Look at ")
      await paste("https://example.com/shots/stage.png")
      check(`${at}: a pasted reference is a chip`, (await marks()).length === 1, await marks())
      check(`${at}: the paste is announced`, (await ev(`document.querySelector('[role=status]').textContent`)).startsWith("Recognised"))
      await key("Escape")
      await sleep(80)
      check(`${at}: Escape just after the paste keeps it as text`, (await marks()).length === 0 && (await value()) === "Look at https://example.com/shots/stage.png")

      // Multi-line paste, then a composed (IME) word: still aligned, text exact.
      await setDraft("")
      await paste("line one\n  https://example.com/a  \n\n\tweb/src/a.ts:3 end")
      check(`${at}: a multi-line paste makes its chips`, (await marks()).length === 2, await marks())
      await aligned(`${at}: multi-line`)
      await page.send("Input.imeSetComposition", { text: "にほ", selectionStart: 2, selectionEnd: 2 })
      await sleep(60)
      await page.send("Input.insertText", { text: "日本" })
      await sleep(100)
      check(`${at}: IME input lands as composed, chips unchanged`, (await value()).endsWith("end日本") && (await marks()).length === 2, await value())
      await aligned(`${at}: after IME`)

      // Sent: the base composer's text, trimmed, byte for byte; the turn says exactly that.
      const tricky = "  é café \t two  spaces\r\nhttps://example.com/a  and web/src/a.ts:3\n\n  "
      await setDraft(tricky)
      // The base composer sends the textarea's value trimmed; a textarea's value has LF for CRLF.
      const expected = (await value()).trim()
      check(`${at}: the draft keeps decomposed and composed Unicode as typed`, expected.includes("e\u0301") && expected.includes("caf\u00e9"))
      const before = await ev(`document.querySelectorAll('[data-slot="sent-display"]').length`)
      await key("Enter")
      await until(`document.querySelectorAll('[data-slot="sent-display"]').length>${before}`, "the turn is sent")
      const sent = JSON.parse(await ev(`document.querySelector('[data-slot="wire"]').textContent`)).at(-1)
      check(`${at}: the text sent is the base composer's (the draft trimmed), byte for byte`, sent === expected, { sent, expected })
      const shown = await ev(`[...document.querySelectorAll('[data-slot="sent-display"]')].at(-1).textContent`)
      check(`${at}: the sent turn says exactly what was sent`, shown === expected, { shown, expected })
      check(
        `${at}: its references are chips there, saying what was written`,
        (await ev(`[...[...document.querySelectorAll('[data-slot="sent-display"]')].at(-1).querySelectorAll('[data-slot=cite-chip], button[data-kind]')].map(b=>b.textContent)`)).join("|") ===
          "https://example.com/a|web/src/a.ts:3",
      )

      // A reference kept as text in the composer stays text in the sent turn.
      await setDraft("Keep https://example.com/plain as text")
      const end = "Keep https://example.com/plain".length
      await ev(`(${TA}.focus(), ${TA}.setSelectionRange(${end},${end}), true)`)
      await key("Backspace")
      await sleep(60)
      await key("Enter")
      await sleep(200)
      const last = `[...document.querySelectorAll('[data-slot="sent-display"]')].at(-1)`
      check(
        `${at}: a reference kept as text stays text in the sent turn`,
        (await ev(`${last}.textContent`)) === "Keep https://example.com/plain as text" &&
          (await ev(`${last}.querySelectorAll('button').length`)) === 0,
      )

      // What a turn keeps as text is its own: the same URL sent three times, Escape only the second time.
      const orchard = "https://example.test/orchard"
      const turns = () => ev(`document.querySelectorAll('[data-slot="sent-display"]').length`)
      for (const undo of [false, true, false]) {
        await setDraft("")
        await paste(orchard)
        if (undo) {
          await key("Escape")
          await sleep(60)
        }
        const n = await turns()
        await key("Enter")
        await until(`document.querySelectorAll('[data-slot="sent-display"]').length>${n}`, "the turn is sent")
      }
      const counts = await ev(
        `[...document.querySelectorAll('[data-slot="sent-display"]')].slice(-3).map(d=>d.querySelectorAll('[data-slot=cite-chip], button[data-kind]').length)`,
      )
      check(`${at}: the same text sent three times, kept as text only the second time: chips 1, 0, 1`, counts.join() === "1,0,1", counts)

      // Escape after pasting the same reference again before it: only the new one is kept as text.
      await setDraft("")
      await paste(`${orchard} `)
      await ev(`(${TA}.focus(), ${TA}.setSelectionRange(0,0), true)`)
      await sleep(60)
      await paste(`${orchard} `)
      check(`${at}: the same reference pasted again before it is a second chip`, (await marks()).length === 2, await marks())
      await key("Escape")
      await sleep(80)
      const kept = await ev(`[...document.querySelectorAll('[data-slot="prompt-input-mark"]')].map(m=>m.dataset.start ?? m.textContent)`)
      const firstMarkAt = await ev(
        `(()=>{const m=document.querySelector('[data-slot="prompt-input-mark"]'); if(!m) return -1; let n=0, x=m; while((x=x.previousSibling)) n+=(x.textContent||'').length; return n})()`,
      )
      check(
        `${at}: Escape keeps only the pasted (first) one as text, the earlier one stays a chip`,
        (await marks()).length === 1 && firstMarkAt === orchard.length + 1,
        { kept, firstMarkAt },
      )

      // Escape once the caret has moved off the paste's end does nothing.
      await setDraft("")
      await paste(orchard)
      await key("ArrowLeft", "ArrowLeft", 37)
      await sleep(60)
      await key("Escape")
      await sleep(80)
      check(`${at}: Escape after the caret moved keeps the chip`, (await marks()).length === 1, await marks())
      await key("ArrowRight", "ArrowRight", 39)
      await sleep(60)
      await key("Escape")
      await sleep(80)
      check(`${at}: and coming back to the paste's end does not bring the undo back`, (await marks()).length === 1, await marks())

      // Text typed before, inside and after a chip moves its mark with it: each mark covers exactly
      // the reference it stands for in the text now, never the text that used to be there.
      const placed = () =>
        ev(`[...document.querySelectorAll('[data-slot="prompt-input-mark"]')].map(m=>{let n=0,x=m; while((x=x.previousSibling)) n+=(x.textContent||'').length; return {at:n, text:m.textContent}})`)
      const typeAt = async (pos, text) => {
        await ev(`(${TA}.focus(), ${TA}.setSelectionRange(${pos},${pos}), true)`)
        await page.send("Input.insertText", { text })
        await sleep(120)
      }
      const exactly = async (label, want) => {
        const got = await placed()
        const v = await value()
        const ok = JSON.stringify(got) === JSON.stringify(want) && got.every((m) => v.slice(m.at, m.at + m.text.length) === m.text)
        check(`${at}: ${label}`, ok, { got, want, value: v })
      }
      await setDraft(`Read ${orchard} today`)
      await exactly("a chip in a draft", [{ at: 5, text: orchard }])
      await typeAt(0, "See ")
      await exactly("typing before a chip moves its mark", [{ at: 9, text: orchard }])
      const inside = 9 + orchard.indexOf("orch") + 4
      await typeAt(inside, "X")
      await exactly("typing inside a chip makes the mark the reference it now is", [{ at: 9, text: "https://example.test/orchXard" }])
      await typeAt((await value()).length, " now")
      await exactly("typing after a chip leaves its mark", [{ at: 9, text: "https://example.test/orchXard" }])
    }
  }
} finally {
  page?.close?.()
  await stopAndRemove([browser, vite].filter(Boolean), temp)
}
writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2))
console.log(`composer chips: ${checks.length - failures.length}/${checks.length} checks passed; report in ${out}`)
if (failures.length) process.exit(1)
