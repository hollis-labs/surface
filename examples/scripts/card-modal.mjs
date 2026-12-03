#!/usr/bin/env node
/**
 * A 20-item Gatecrasher review batch (approvals.review, ~15 facts, flags and 13 fields per item, as
 * the Registry sends) wherever a card is drawn over the page: the pop-up, the modal (a card its
 * sender waits on), and the Requests window's focus and Work-through views. At 1280x720 and
 * 390x844, in dark and light.
 *
 * In each place the card's header and actions stay in view and its body scrolls. The pop-up and the
 * modal close with Esc, with their visible X, and the modal with a click outside it; focus goes back
 * to what had it; and closing answers nothing: the card is still pending on the server.
 *
 * Builds nothing: runs bin/demo (DESK_DEMO=<path> for another). Needs Chrome (CHROME=<path>).
 *   node scripts/card-modal.mjs [--out <dir>]
 * Writes report.json and a capture per place, size and theme to --out.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { freePort, openPage, sleep, stopAndRemove, waitFor } from "../../scripts/rendered-browser.mjs"

const root = resolve(import.meta.dirname, "../..")
const arg = process.argv.indexOf("--out")
const out = resolve(arg < 0 ? join(tmpdir(), "surface-card-modal-check") : process.argv[arg + 1])
const demo = process.env.DESK_DEMO || join(root, "bin/demo")
const chrome =
  process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync)
if (!chrome) throw new Error("No Chrome; set CHROME")
if (!existsSync(demo)) throw new Error(`No ${demo}; run make all first`)
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(join(tmpdir(), "surface-card-modal-"))

const checks = []
const failures = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  if (!ok) failures.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`)
  console.log(`${ok ? "ok" : "FAIL"}: ${name}`)
  return !!ok
}

// A batch as the Registry sends one: 20 items, ~15 facts, flags and 13 fields each.
const effects = ["read", "write", "network", "exec", "admin"]
const flagsPool = ["signal_disagreement", "abstained", "new_tool", "tier_raised", "owner_unknown"]
const names = ["cerberus_health", "cerberus_lockdown", "tether_message_send", "torque_task_create", "easel_chart"]
const factLabels = ["effect", "server", "transport", "owner", "first_seen", "last_seen", "calls_7d", "errors_7d"]
const items = Array.from({ length: 20 }, (_, i) => {
  const name = `${names[i % 5]}_${i + 1}`
  const effect = effects[i % 5]
  return {
    id: `tool:mcp/server${i % 4}/${name}`,
    title: name,
    summary: `Proposed: ${effect}; seen in 3 sessions; owner agent-system/${name}.`,
    facts: [
      ...factLabels.map((label, k) => ({ label, value: `${label} value ${k}` })),
      ...["classifier", "confidence", "signal_a", "signal_b", "doc", "schema_hash", "source_path"].map((label) => ({
        label,
        value: label === "doc" ? `https://registry.example.test/tools/${name}` : `${label} of ${name}`,
      })),
    ],
    flags: i % 3 === 0 ? [flagsPool[i % 5], flagsPool[(i + 2) % 5]] : i % 3 === 1 ? [flagsPool[i % 5]] : [],
    fields: {
      approval_tier: i % 4 === 0 ? "elevated" : "standard",
      effect,
      read_only: effect === "read",
      network: effect === "network",
      destructive: effect === "admin",
      ttl_seconds: 600,
      max_calls: 100,
      scopes: ["tools.read", `tools.${effect}`],
      owner: "team-a",
      category: "ops",
      visibility: "internal",
      deprecated: false,
      notes: "",
    },
  }
})
const payload = {
  summary: "Tool catalog sync from the agent-system repo: 20 tools changed since the last approved catalog.",
  head: "elevated · review · from registry",
  requested_by: "svc_registry (service)",
  tier: "elevated",
  source: "registry",
  kind: "review",
  expires: new Date(Date.now() + 3600e3).toISOString(),
  gate: { tier: "elevated", source: "registry", kind: "review" },
  items,
}

let app, browser
let n = 0
try {
  const port = await freePort()
  const cdp = await freePort()
  const base = `http://127.0.0.1:${port}`
  app = spawn(demo, [], {
    cwd: root,
    env: {
      ...process.env,
      HOME: temp,
      DEMO_ADDR: `127.0.0.1:${port}`,
      DEMO_DATA_DIR: join(temp, "data"),
      XDG_CONFIG_HOME: join(temp, "config"),
    },
    stdio: "ignore",
  })
  await waitFor(`${base}/readyz`, { timeout: 30000 })
  const api = async (path, method = "GET", body) => {
    const r = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Origin: base },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
    return r.status === 204 ? undefined : r.json()
  }
  const show = (blocking) =>
    api("/api/cards", "POST", {
      kind: "approvals.review",
      title: "registry: review 20 items",
      risk: "medium",
      subject: `approval:apr_${++n}`,
      blocking,
      payload,
    })
  // Every window closed, so each place starts as a person would open it.
  const closeAll = async () => {
    const desk = await api("/api/desk").catch(() => null)
    for (const w of desk?.wins ?? desk?.windows ?? [])
      await api("/api/desk/actions", "POST", { type: "close", id: w.id, force: true }).catch(() => {})
  }
  const pending = async (id) => (await api(`/api/cards/${id}`)).status === undefined
  const clearAll = async () => {
    for (const c of await api("/api/cards"))
      if (!c.status) await api(`/api/cards/${c.id}/response`, "POST", { status: "canceled" }).catch(() => {})
  }

  browser = spawn(
    chrome,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      `--remote-debugging-port=${cdp}`,
      `--user-data-dir=${join(temp, "chrome")}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  )
  const page = await openPage(cdp)
  await page.send("Page.enable")
  const ev = (s) => page.evaluate(s)
  const until = async (s, what = s, tries = 100) => {
    for (let i = 0; i < tries; i++) {
      if (await ev(s)) return true
      await sleep(100)
    }
    throw new Error(`Browser condition timed out: ${what}`)
  }
  const shoot = async (file) => {
    await sleep(300)
    const shot = await page.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(join(out, file), Buffer.from(shot.data, "base64"))
  }
  const key = async (k) => {
    for (const type of ["keyDown", "keyUp"])
      await page.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: k === "Escape" ? 27 : 0 })
  }
  const click = async (x, y) => {
    for (const type of ["mousePressed", "mouseReleased"])
      await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 })
  }
  // Where a card is: its header, its footer (the actions), whether its body scrolls.
  const geometry = (scope) => `(() => {
    const card = document.querySelector(${JSON.stringify(`${scope} [data-slot=card-approvals-review]`)})
    if (!card) return null
    const r = card.getBoundingClientRect()
    const head = card.querySelector('[data-slot=card-header]')?.getBoundingClientRect()
    const pane = card.closest('[data-requests-pane]')
    const footer = pane
      ? pane.closest('[data-window]')?.querySelector('[role=group][aria-label^="Actions for"] [data-slot=card-footer]')
      : card.querySelector('[data-slot=card-footer]')
    const foot = footer?.getBoundingClientRect()
    let body = card.querySelector('[data-slot=card-content]')
    while (body && !(body.scrollHeight > body.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(body).overflowY))) {
      body = body.parentElement
    }
    const submit = [...(footer?.querySelectorAll('button') || [])].find(b => b.textContent.includes('Submit'))?.getBoundingClientRect()
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), headTop: head && Math.round(head.top),
      footBottom: foot && Math.round(foot.bottom), submitBottom: submit && Math.round(submit.bottom),
      scrolls: !!body && body.scrollHeight > body.clientHeight + 1, vh: innerHeight, vw: innerWidth,
      rows: card.querySelectorAll('li[data-item]').length }
  })()`
  const inView = (g, where) => {
    check(`${where}: the card is drawn with its 20 items`, g && g.rows === 20, g)
    if (!g) return
    check(`${where}: the header is in view`, g.headTop >= 0, g)
    check(`${where}: the actions (Submit) are in view`, g.submitBottom > 0 && g.submitBottom <= g.vh, g)
    check(`${where}: the body scrolls`, g.scrolls, g)
  }
  const markFocus = `(() => { const b = document.querySelector('button'); b.setAttribute('data-focus-mark', ''); b.focus(); return document.activeElement === b })()`
  const focusBack = `document.activeElement?.hasAttribute('data-focus-mark') === true`

  for (const [width, height] of [
    [1280, 720],
    [390, 844],
  ])
    for (const theme of ["dark", "light"]) {
      const at = `${width}x${height} ${theme}`
      const file = (name) => `${name}-${width}x${height}-${theme}.png`
      await clearAll()
      await closeAll()
      await page.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 500,
      })
      await page.navigate(`${base}/`)
      await until(`!!document.querySelector('[data-slot=app-frame]') || document.querySelectorAll('button').length > 3`)
      // Light: the gallery's light audit fixture (shipped palettes are dark), applied as the theme
      // package applies a palette, and kept if the page applies its own again.
      if (theme === "light")
        await ev(`(() => {
          const d = document.documentElement
          const vars = { "--p-bg": "#ffffff", "--p-fg": "#1f2937", "--p-muted": "#8f959e", "--p-accent": "#1756a9",
            "--p-accent-2": "#00727a", "--p-selection": "#c5d5ea", "--p-red": "#b42318", "--p-green": "#167443",
            "--p-yellow": "#8c6200", "--p-blue": "#1756a9", "--p-magenta": "#943d87", "--p-cyan": "#00727a", "--p-orange": "#a0430c" }
          const apply = () => { if (d.classList.contains("dark")) d.classList.remove("dark"); if (d.style.colorScheme !== "light") d.style.colorScheme = "light"; for (const [k, v] of Object.entries(vars)) if (d.style.getPropertyValue(k) !== v) d.style.setProperty(k, v) }
          apply()
          new MutationObserver(apply).observe(d, { attributes: true, attributeFilter: ["class", "style"] })
          return true
        })()`)
      await sleep(500)

      // The modal: a card its sender waits on.
      for (const how of ["Escape", "X", "outside"]) {
        await ev(markFocus)
        const card = await show(true)
        await until(`!!document.querySelector('[data-card-modal] [data-slot=card-approvals-review]')`, "the modal")
        await sleep(300)
        if (how === "Escape") {
          inView(await ev(geometry("[data-card-modal]")), `modal ${at}`)
          await shoot(file("modal"))
        }
        const x = await ev(
          `(() => { const b = document.querySelector('[data-card-modal] [data-slot=dialog-close]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, visible: r.width > 0 && r.top >= 0 && r.right <= innerWidth } })()`,
        )
        if (how === "X") {
          check(`modal ${at}: has a visible close (X)`, x?.visible, x)
          await shoot(file("modal-close-x"))
        }
        if (how === "Escape") await key("Escape")
        if (how === "X") await click(x.x, x.y)
        if (how === "outside") await click(4, Math.round(height / 2))
        await until(`!document.querySelector('[data-card-modal]')`, `the modal closes with ${how}`, 50).then(
          () => check(`modal ${at}: closes with ${how}`, true),
          () => check(`modal ${at}: closes with ${how}`, false),
        )
        await sleep(200)
        check(`modal ${at}: focus is back where it was after ${how}`, await ev(focusBack))
        check(`modal ${at}: closing with ${how} answered nothing (still pending)`, await pending(card.id))
      }
      await clearAll()
      await sleep(400)

      // The pop-up: a card nobody blocks on.
      const pop = await show(false)
      await until(`!!document.querySelector('[data-slot=card-toast] [data-slot=card-approvals-review]')`, "the pop-up")
      await sleep(300)
      inView(await ev(geometry("[data-slot=card-toast]")), `pop-up ${at}`)
      const popX = await ev(
        `(() => { const b = document.querySelector('[data-slot=card-toast] > button'); const r = b?.getBoundingClientRect(); return !!r && r.width > 0 && r.top >= 0 })()`,
      )
      check(`pop-up ${at}: has a visible close (X)`, popX)
      await shoot(file("popup"))
      await ev(`document.querySelector('[data-slot=card-toast] [data-slot=card-approvals-review] button').focus()`)
      await key("Escape")
      await until(`!document.querySelector('[data-slot=card-toast]')`, "the pop-up closes with Esc", 50).then(
        () => check(`pop-up ${at}: closes with Esc`, true),
        () => check(`pop-up ${at}: closes with Esc`, false),
      )
      check(`pop-up ${at}: closing answered nothing (still pending)`, await pending(pop.id))

      // Two long pop-ups stacked (36 batches waiting is the normal case): each keeps its header and
      // actions in view, not only the first.
      const pops = [await show(false), await show(false)]
      await until(`document.querySelectorAll('[data-slot=card-toast] [data-slot=card-approvals-review]').length === 2`, "two pop-ups")
      await sleep(400)
      const stacked = await ev(`[...document.querySelectorAll('[data-slot=card-toast] [data-slot=card-approvals-review]')].map(c => {
        const r = c.getBoundingClientRect(); const head = c.querySelector('[data-slot=card-header]')?.getBoundingClientRect()
        const s = [...c.querySelectorAll('button')].find(b => b.textContent.includes('Submit'))?.getBoundingClientRect()
        const body = c.querySelector('[data-slot=card-content]')
        return { top: Math.round(r.top), headTop: head && Math.round(head.top), submitBottom: s && Math.round(s.bottom), vh: innerHeight, scrolls: !!body && body.scrollHeight > body.clientHeight + 1 } })`)
      stacked.forEach((g, i) => {
        check(`stacked pop-up ${i + 1} ${at}: header in view`, g.headTop >= 0, g)
        check(`stacked pop-up ${i + 1} ${at}: actions (Submit) in view`, g.submitBottom > 0 && g.submitBottom <= g.vh, g)
        check(`stacked pop-up ${i + 1} ${at}: body scrolls`, g.scrolls, g)
      })
      await shoot(file("popup-stacked"))
      for (const p of pops) check(`stacked pop-up ${at}: still pending`, await pending(p.id))
      for (const p of pops) await api(`/api/cards/${p.id}/response`, "POST", { status: "canceled" }).catch(() => {})

      // The Requests window: its focus view, then Work through.
      for (const [name, args] of [
        ["requests-focus", { manual: true, card: pop.id }],
        ["requests-workthrough", { manual: true, work: true, card: pop.id }],
      ]) {
        await closeAll()
        await api("/api/commands/open.surface.requests", "POST", { args })
        // At phone width the queue comes first: the request opens as its own page on a tap.
        await sleep(800)
        await ev(
          `(() => { if (document.querySelector('[data-requests-pane] [data-slot=card-approvals-review]')) return true; const o = document.querySelector('[role=option]'); o?.click(); return !!o })()`,
        )
        await until(`!!document.querySelector('[data-requests-pane] [data-slot=card-approvals-review]')`, name)
        await sleep(600)
        inView(await ev(geometry("[data-requests-pane]")), `${name} ${at}`)
        await shoot(file(name))
      }
    }
} catch (err) {
  failures.push(String(err?.stack ?? err))
  console.error(err)
} finally {
  await stopAndRemove([browser, app], temp)
}
writeFileSync(join(out, "report.json"), JSON.stringify({ checks, failures }, null, 2))
console.log(`${checks.length - failures.length} of ${checks.length} checks passed; captures in ${out}`)
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
