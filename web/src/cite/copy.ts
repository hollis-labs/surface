/**
 * Copying text that has chips in it. A chip is a draggable button, and Chromium leaves a
 * draggable element out of a text selection (it computes `user-select: none` for it), so
 * selecting a message and copying it gave the prose with a gap where each reference was:
 * "Your decision is recorded at ." Firefox and WebKit copy the chip's short label instead,
 * which is not the reference either.
 *
 * Each chip carries what it stands for as written (CITE_COPY_ATTR: a bare reference's token,
 * a link's Markdown). When a copy's selection holds a chip, the copied text is the selection
 * with each chip put back as written, and the HTML has a link where the chip had one.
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

const OFFSCREEN = "position:fixed;left:-100000px;top:0;width:60ch;white-space:normal;pointer-events:none"

/** The selection's text and HTML with its chips as written; null when it holds no chip. */
export function selectionWithCites(ranges: Range[]): { text: string; html: string } | null {
  const plain = document.createElement("div")
  const rich = document.createElement("div")
  let found = false
  for (const range of ranges) {
    const text = range.cloneContents()
    const html = range.cloneContents()
    for (const chip of text.querySelectorAll(`[${CITE_COPY_ATTR}]`)) {
      found = true
      chip.replaceWith(document.createTextNode(chip.getAttribute(CITE_COPY_ATTR) ?? ""))
    }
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
    plain.append(text)
    rich.append(html)
  }
  if (!found) return null
  // innerText needs the text laid out, so paragraphs and list items keep their line breaks.
  plain.setAttribute("style", OFFSCREEN)
  plain.setAttribute("aria-hidden", "true")
  document.body.append(plain)
  const text = plain.innerText
  plain.remove()
  return { text, html: rich.innerHTML }
}

function onCopy(e: ClipboardEvent) {
  if (e.defaultPrevented || !e.clipboardData) return
  const sel = document.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return
  const ranges = Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i))
  const out = selectionWithCites(ranges)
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
