/**
 * Copying text that has chips in it. A chip is a draggable button, and Chromium leaves a
 * draggable element out of a text selection (it computes `user-select: none` for it), so
 * selecting a message and copying it gave the prose with a gap where each reference was:
 * "Your decision is recorded at ." Firefox and WebKit copy the chip's short label instead,
 * which is not the reference either.
 *
 * Each chip carries what it stands for as written (CITE_COPY_ATTR: a bare reference's token,
 * a link's Markdown). When a copy's selection holds a chip, the copied text is the browser's own
 * text of the selection with each chip put back as written, and the HTML has a link where the
 * chip had one.
 */

/** The attribute on a chip with the text it copies as. */
export const CITE_COPY_ATTR = "data-cite-copy"
/** The attribute on a chip with the address it links to, when it has one. */
export const CITE_HREF_ATTR = "data-cite-href"

/** What a chip copies as: a labelled link as Markdown, anything else as it was written. */
export function citeCopyText(raw: string, label?: string, href?: string): string {
  if (href && label && label !== href) return `[${label}](${href})`
  return raw
}

const CHIP = `[${CITE_COPY_ATTR}]`
// Text fields: Selection.toString() leaves out their values, but the browser's copy puts them in.
const FIELD =
  'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"], input[type="tel"], input[type="number"]'

/** What stands in a range's text that toString() does not give: its chips and text fields, in order. */
function stopsIn(range: Range): Element[] {
  const root = range.commonAncestorContainer
  const el = root instanceof Element ? root : root.parentElement
  if (!el) return []
  const own = el.closest(CHIP)
  if (own) return [own]
  return [...el.querySelectorAll(`${CHIP}, ${FIELD}`)].filter((stop) => range.intersectsNode(stop))
}

const stopText = (stop: Element) =>
  stop.hasAttribute(CITE_COPY_ATTR)
    ? (stop.getAttribute(CITE_COPY_ATTR) ?? "")
    : (stop as HTMLInputElement | HTMLTextAreaElement).value

/**
 * The selection's text with each chip as written, or null when it holds no chip. Everything
 * between chips (and text fields, whose values the browser copies) is serialised by the
 * browser itself, the selection set to that stretch alone, so block breaks copy as they do
 * without chips. The selection is put back as it was.
 */
function selectionText(sel: Selection, ranges: Range[]): string | null {
  const per = ranges.map((r) => ({ range: r, stops: stopsIn(r) }))
  if (!per.some((p) => p.stops.some((stop) => stop.hasAttribute(CITE_COPY_ATTR)))) return null
  const said = (r: Range) => {
    sel.removeAllRanges()
    sel.addRange(r)
    return sel.toString()
  }
  const inside = (stop: Element, node: Node) => stop === node || stop.contains(node)
  const parts: string[] = []
  // toString() applies text-transform and the browser's copy does not ("ts", shown as "TS"):
  // switched off while the text is read. Nothing is drawn before it is back.
  const plain = document.createElement("style")
  plain.textContent = "*, *::before, *::after { text-transform: none !important; }"
  document.head.append(plain)
  try {
    for (const { range, stops } of per) {
      if (!stops.length) {
        parts.push(said(range))
        continue
      }
      let from = range.cloneRange()
      for (const stop of stops) {
        if (!inside(stop, from.startContainer)) {
          const before = from.cloneRange()
          before.setEndBefore(stop)
          if (!before.collapsed) parts.push(said(before))
        }
        parts.push(stopText(stop))
        from = range.cloneRange()
        from.setStartAfter(stop)
      }
      const last = stops[stops.length - 1]
      if (!inside(last, range.endContainer) && !from.collapsed) parts.push(said(from))
    }
  } finally {
    plain.remove()
    sel.removeAllRanges()
    for (const r of ranges) sel.addRange(r)
  }
  return parts.join("")
}

/** The selection's HTML with its chips as written: a link where the chip had an address. */
function selectionHTML(ranges: Range[]): string {
  const rich = document.createElement("div")
  for (const range of ranges) {
    const html = range.cloneContents()
    for (const chip of html.querySelectorAll(`[${CITE_COPY_ATTR}]`)) {
      const href = chip.getAttribute(CITE_HREF_ATTR)
      const label = chip.textContent || chip.getAttribute(CITE_COPY_ATTR) || ""
      if (href && /^https?:/i.test(href)) {
        const a = document.createElement("a")
        a.href = href
        a.textContent = label
        chip.replaceWith(a)
      } else chip.replaceWith(document.createTextNode(chip.getAttribute(CITE_COPY_ATTR) ?? ""))
    }
    rich.append(html)
  }
  return rich.innerHTML
}

/** The selection's text and HTML with its chips as written; null when it holds no chip. */
export function selectionWithCites(sel: Selection): { text: string; html: string } | null {
  const ranges = Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).cloneRange())
  const text = selectionText(sel, ranges)
  return text === null ? null : { text, html: selectionHTML(ranges) }
}

function onCopy(e: ClipboardEvent) {
  if (e.defaultPrevented || !e.clipboardData) return
  const sel = document.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return
  const out = selectionWithCites(sel)
  if (!out) return
  e.clipboardData.setData("text/plain", out.text)
  e.clipboardData.setData("text/html", out.html)
  e.preventDefault()
}

let installed = false

/** Copy chips as written, page-wide. Called by every chip; listens once. */
export function installCiteCopy() {
  if (installed || typeof document === "undefined") return
  installed = true
  document.addEventListener("copy", onCopy)
}
