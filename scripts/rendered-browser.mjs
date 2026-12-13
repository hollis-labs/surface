// Shared CDP helpers. No hidden-scrollbar browser flag: the audit must see those defects.
import { readdirSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:net"
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
export const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
/** How long a headless Chrome may take to answer on its debugging port. Hosted CI runners have
 * taken more than 10 seconds to start it; a page that never comes still fails, just later. */
export const CHROME_START_MS = 60000

/**
 * Stop the processes a check started (Chrome, the app, a dev server), wait until each has
 * exited, then remove the check's temporary directory. Chrome's helper processes outlive its
 * main process and keep writing its profile, so removing the directory after a fixed sleep, or
 * even once the main process had exited, failed now and then (ENOTEMPTY) and turned a passing
 * check red. Start Chrome with `detached: true` so it leads its own process group, and the
 * whole group is stopped. Anything still running that names the check's own temporary directory
 * on its command line (a Chrome process that left the group, as one did on a CI runner for
 * hours) is then killed too: the directory is unique to this run, so nothing else matches. A
 * directory that still cannot be removed is reported, not thrown: cleanup is not what a check
 * checks.
 */
export async function stopAndRemove(procs, dir, { grace = 2000 } = {}) {
  const signal = (proc, sig) => {
    // A process started detached leads its own group: signal the whole group. Any other has
    // no group of that id (ESRCH), and is signalled alone.
    try {
      process.kill(-proc.pid, sig)
    } catch {
      try {
        proc.kill(sig)
      } catch {}
    }
  }
  await Promise.all(
    procs.filter(Boolean).map(async (proc) => {
      if (proc.exitCode === null && proc.signalCode === null) {
        const done = new Promise((r) => proc.once("exit", r))
        signal(proc, "SIGTERM")
        if (!(await Promise.race([done.then(() => true), sleep(grace).then(() => false)]))) {
          signal(proc, "SIGKILL")
          await done
        }
      }
      // What is left of its group (Chrome's helpers) goes too.
      signal(proc, "SIGKILL")
    }),
  )
  if (!dir) return
  killNaming(dir)
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch (err) {
    console.warn(`cleanup: could not remove ${dir}: ${err.code ?? err}`)
  }
}
/** SIGKILL every other process whose command line contains dir (Linux /proc; elsewhere a no-op). */
export function killNaming(dir) {
  if (!dir || dir.length < 8) return []
  let pids
  try {
    pids = readdirSync("/proc").filter((e) => /^\d+$/.test(e) && Number(e) !== process.pid)
  } catch {
    return []
  }
  const killed = []
  for (const pid of pids) {
    let cmd
    try {
      cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8")
    } catch {
      continue
    }
    if (!cmd.includes(dir)) continue
    try {
      process.kill(Number(pid), "SIGKILL")
      killed.push(Number(pid))
    } catch {}
  }
  if (killed.length) console.warn(`cleanup: killed ${killed.length} leftover process(es) naming ${dir}`)
  return killed
}
export async function waitFor(url, { timeout = 10000, interval = 100, ready = () => true } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    try {
      const r = await fetch(url)
      if (r.ok && (await ready(r.clone()))) return r
    } catch {}
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${url} after ${timeout} ms`)
    await sleep(interval)
  }
}
/** `onEvent(method, params)` is told every CDP event (console calls, exceptions, log entries) once enabled. */
export async function openPage(port, { timeout = CHROME_START_MS, onEvent } = {}) {
  // Wait for a page target too: Chrome can answer /json before about:blank is listed.
  const hasPage = async (r) => (await r.json()).some((t) => t.type === "page" && t.webSocketDebuggerUrl)
  const targets = await (await waitFor(`http://127.0.0.1:${port}/json`, { timeout, ready: hasPage })).json()
  const ws = new WebSocket(targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl).webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  let id = 0
  const pending = new Map()
  const waiters = new Set()
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (!message.id) {
      if (message.method) {
        onEvent?.(message.method, message.params)
        for (const w of [...waiters]) if (w.method === message.method) w.resolve(message.params)
      }
      return
    }
    const p = pending.get(message.id)
    if (p) {
      pending.delete(message.id)
      clearTimeout(p.timer)
      message.error ? p.reject(new Error(JSON.stringify(message.error))) : p.resolve(message.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const key = ++id
      const timer = setTimeout(() => {
        pending.delete(key)
        reject(new Error(`CDP timed out: ${method}`))
      }, 20000)
      pending.set(key, { resolve, reject, timer })
      ws.send(JSON.stringify({ id: key, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "Browser evaluation failed")
    return r.result.value
  }
  // The next event of this kind, or an error after `timeout` ms.
  const next = (method, timeout = 30000) => {
    let w
    const done = new Promise((resolve, reject) => {
      w = { method, resolve, timer: setTimeout(() => reject(new Error(`CDP event timed out: ${method}`)), timeout) }
      waiters.add(w)
    })
    return done.finally(() => {
      clearTimeout(w.timer)
      waiters.delete(w)
    })
  }
  // Navigate and wait until the page has loaded. Evaluating while the old document is torn
  // down can hang until the CDP timeout, which made a check over many pages fail now and then
  // ("CDP timed out: Runtime.evaluate"). Needs Page.enable.
  const navigate = async (url, timeout = 30000) => {
    const loaded = next("Page.loadEventFired", timeout)
    loaded.catch(() => {})
    const r = await send("Page.navigate", { url })
    if (r.errorText) throw new Error(`navigation to ${url} failed: ${r.errorText}`)
    // A change of the fragment only stays in the same document and fires no load event.
    if (r.loaderId) await loaded
  }
  return { send, evaluate, navigate, next, close: () => ws.close() }
}

// Serialized into the page, so this deliberately has no module-scope dependencies.
export function measure(rootSelector) {
  const root = document.querySelector(rootSelector)
  if (!root) throw new Error(`No audit root: ${rootSelector}`)
  const rootBox = root.getBoundingClientRect()
  const sizes = new Set(),
    faces = new Set(),
    issues = []
  let texts = 0
  // The opt-in Foundation preview (data-foundation, set beside data-palette on its boundary) draws its own
  // type scale. Text is judged by the NEAREST effective palette boundary: under a Foundation boundary its
  // sizes are checked against that boundary's own role tokens, resolved here so text scaling and the root
  // size are honoured; under any other palette boundary, including a shipped palette nested inside a
  // Foundation preview, they go to `sizes` and meet the shipped contract exactly as before.
  const ROLES = ["meta", "label", "chrome", "body", "title", "heading", "reading"]
  const foundationSizes = new Set(),
    unexpectedFoundation = new Set()
  let foundationTexts = 0
  const roleCache = new Map()
  const rolePx = (boundary) => {
    if (!roleCache.has(boundary)) {
      const px = new Set()
      for (const role of ROLES) {
        const probe = document.createElement("span")
        probe.style.cssText = `position:absolute;visibility:hidden;font-size:var(--type-${role}-size)`
        boundary.appendChild(probe)
        px.add(getComputedStyle(probe).fontSize)
        probe.remove()
      }
      roleCache.set(boundary, px)
    }
    return roleCache.get(boundary)
  }
  const foundationBoundary = (el) => {
    const boundary = el.closest("[data-palette]")
    return boundary?.hasAttribute("data-foundation") ? boundary : null
  }
  const foundationSizeOk = (boundary, size) => rolePx(boundary).has(size)
  const visible = (el) => {
    const s = getComputedStyle(el),
      r = el.getBoundingClientRect()
    // Base UI's Progress supplies an intentionally hidden measuring/presentation
    // span. It is not clipped visible text; keep ordinary clipped nodes auditable.
    if (el.getAttribute("role") === "presentation" && s.clipPath === "inset(50%)" && r.width <= 1 && r.height <= 1)
      return false
    return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) !== 0 && r.width > 0 && r.height > 0
  }
  const name = (el) =>
    el.getAttribute("aria-label") ||
    el
      .getAttribute("aria-labelledby")
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent || "")
      .join(" ")
      .trim() ||
    el.textContent?.trim() ||
    el.getAttribute("title") ||
    el.querySelector("img[alt]")?.getAttribute("alt")
  const signature = (el) =>
    `${el.tagName.toLowerCase()}${el.getAttribute("data-slot") ? `[data-slot=${el.getAttribute("data-slot")}]` : ""}`
  for (const el of [root, ...root.querySelectorAll("*")]) {
    if (!visible(el)) continue
    const css = getComputedStyle(el)
    const directText = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
    if (directText.length) {
      texts++
      const foundation = foundationBoundary(el)
      if (foundation) {
        foundationTexts++
        foundationSizes.add(css.fontSize)
        if (!foundationSizeOk(foundation, css.fontSize)) unexpectedFoundation.add(css.fontSize)
      } else sizes.add(css.fontSize)
      faces.add(css.fontFamily)
      const intended = css.textOverflow === "ellipsis" || (css.webkitLineClamp && css.webkitLineClamp !== "none")
      if (!intended)
        for (const node of directText) {
          const range = document.createRange()
          range.selectNodeContents(node)
          const boxes = [...range.getClientRects()]
          let ancestor = el
          let checkX = true, checkY = true
          while (ancestor && root.contains(ancestor)) {
            const style = getComputedStyle(ancestor),
              box = ancestor.getBoundingClientRect()
            // Text outside an actual scrollport remains reachable by scrolling. Outer
            // clipping in that axis is not lost text; inner hidden boxes still fail.
            if (["auto", "scroll"].includes(style.overflowX)) checkX = false
            if (["auto", "scroll"].includes(style.overflowY)) checkY = false
            const hiddenX = checkX && ["hidden", "clip"].includes(style.overflowX),
              hiddenY = checkY && ["hidden", "clip"].includes(style.overflowY)
            if (
              (hiddenX || hiddenY) &&
              boxes.some(
                (r) =>
                  (hiddenX && (r.left < box.left - 2 || r.right > box.right + 2)) ||
                  (hiddenY && (r.top < box.top - 2 || r.bottom > box.bottom + 2)),
              )
            ) {
              issues.push(`clipped-text:${signature(el)}`)
              break
            }
            if (style.textOverflow === "ellipsis") break
            ancestor = ancestor.parentElement
          }
        }
    }
    // A list row reads from its start edge, whatever tag renders it. A button row inherits the
    // browser's centred button text unless the row resets it (DR-001 class).
    if (directText.length && css.textAlign === "center" && el.closest('[data-slot="item"]'))
      issues.push(`centered-row-text:${signature(el)}`)
    if ((el.tagName === "BUTTON" || el.getAttribute("role") === "button") && !name(el))
      issues.push(`icon-name:${signature(el)}`)
    if (
      el.matches(
        '.xterm .scrollbar.vertical .slider, [data-radix-scroll-area-scrollbar], [data-slot="scroll-area-scrollbar"]',
      ) &&
      getComputedStyle(el).opacity !== "0"
    )
      issues.push(`third-party-scrollbar:${signature(el)}`)
    if (
      (el.scrollHeight > el.clientHeight + 2 && ["auto", "scroll"].includes(css.overflowY)) ||
      (el.scrollWidth > el.clientWidth + 2 && ["auto", "scroll"].includes(css.overflowX))
    ) {
      const bar = getComputedStyle(el, "::-webkit-scrollbar")
      if (css.scrollbarWidth !== "none" && bar.display !== "none" && bar.width !== "0px" && bar.height !== "0px")
        issues.push(`scrollbar:${signature(el)}`)
    }
  }
  return {
    texts,
    sizes: [...sizes].sort(),
    faces: [...faces].sort(),
    foundation: { texts: foundationTexts, sizes: [...foundationSizes].sort(), unexpected: [...unexpectedFoundation].sort() },
    issues: issues.reduce((out, x) => ((out[x] = (out[x] || 0) + 1), out), {}),
    box: { width: rootBox.width, height: rootBox.height },
  }
}
